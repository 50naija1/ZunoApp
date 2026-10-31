import * as Notifications from "expo-notifications";
import { AppState, AppStateStatus } from "react-native";
import { io, Socket } from "socket.io-client";

const SERVER = "https://zuno.ng";

let socket:      Socket | null = null;
let currentId:   string | number | null = null;
let appStateSub: any = null;

// NEW: separate admin id, tracked alongside artisan's currentId
let currentAdminId: string | number | null = null;

// NEW: guest id — the guest (customer) app never called connect()/connectAdmin()
// anywhere, which meant `socket` stayed null on that device and every
// joinChatRoom()/onChatMessage() call there was silently a no-op. This lets
// the guest app bring the same shared socket to life the same way artisan
// and admin already do.
let currentGuestId: string | number | null = null;

// ── Job alert callbacks ───────────────────────────────────────────────────────
const callbacks = new Set<(job: any) => void>();

// ── Account update callbacks (suspend, unsuspend, verified, plan_updated) ─────
const accountCallbacks = new Set<(update: any) => void>();

// ── Job cancelled by artisan callbacks ───────────────────────────────────────
const jobCancelCallbacks = new Set<(data: any) => void>();

// ── Job taken callbacks (another artisan accepted — stop beep/popup) ──────────
const jobTakenCallbacks = new Set<(data: any) => void>();

// ── Missed job callbacks ──────────────────────────────────────────────────────
const missedJobCallbacks = new Set<(data: any) => void>();

// ── Job alert reminder callbacks (loud re-alerts during the 10-min window) ────
const jobAlertReminderCallbacks = new Set<(data: any) => void>();

// ── NEW: Booking callbacks ────────────────────────────────────────────────────
const bookingCallbacks = new Set<(booking: any) => void>();

// ── NEW: Chat message callbacks ───────────────────────────────────────────────
const chatCallbacks = new Set<(msg: any) => void>();

// ── Typing indicator callbacks ────────────────────────────────────────────────
const typingCallbacks = new Set<(data: any) => void>();

// NEW: Admin alert callbacks
const adminAlertCallbacks = new Set<(alert: any) => void>();

// ── Password reset (live approval) ──
let resetRequestId: string | null = null;   // artisan's private waiting code
let adminAuthToken: string | null = null;   // admin login token for the locked room
const resetNewCallbacks      = new Set<(req: any) => void>();
const resetResolvedCallbacks = new Set<(data: any) => void>();
const resetApprovedCallbacks = new Set<() => void>();
const resetRejectedCallbacks = new Set<() => void>();

// ── NEW (Zuno Chat message-status spec): delivery-ack callbacks ──────────────
// Fires when the OTHER party's client confirms it has a message we sent.
// CLIENT SIDE IS READY. This will never fire until the server relays it —
// see the "message_delivered" listener below and the matching emit in
// emitDelivered(). The server addition needed is identical in shape to how
// "typing" already works: wherever routes/guest.js or routes/artisan.js (or
// wherever the socket server lives) currently does something like
//   io.to(room).emit("typing", { job_id, typing, sender_type })
// it needs one more handler:
//   socket.on("message_delivered", (data) => {
//     io.to(data.room).emit("message_delivered", data); // relay to the room
//   });
// That's the whole addition — no new DB column is required for this to work
// as a live in-app tick; persisting it (so "delivered" survives an app
// restart before the recipient opens the chat) would additionally need an
// is_delivered column on `messages`, set when that handler fires.
const deliveredCallbacks = new Set<(data: { public_id: string; room: string }) => void>();

// ── NEW (Zuno Chat message-status spec): presence callbacks ──────────────────
// Fires when the OTHER party's online/offline status changes. Same situation
// as delivery: the client already announces ITS OWN presence via
// artisan_online / guest_online below, but nothing today pushes that back out
// to whoever is chatting with them. The server needs to, on receiving
// artisan_online / guest_online (and on socket disconnect), broadcast e.g.
//   io.emit("presence", { user_type: "artisan", user_id, online: true, last_seen: null })
//   // and on disconnect:
//   io.emit("presence", { user_type: "artisan", user_id, online: false, last_seen: new Date().toISOString() })
// to whichever rooms/watchers care. Once that exists, onPresence(cb) below
// is where a chat screen would subscribe to drive the "● Online" / "Last
// seen ..." header text. Nothing calls it yet.
const presenceCallbacks = new Set<(data: { user_type: string; user_id: string | number; online: boolean; last_seen: string | null }) => void>();

// ─── Message notifications (sound + system alert) ───────────────────────────
// Centralized here so ANY screen using this shared socket — guest, artisan,
// or admin — gets an audible/visual alert on a new chat message without
// having to wire up its own sound player. Fires once per incoming event,
// regardless of which screen (if any) currently has a listener registered.

let notificationsConfigured = false;

function configureNotificationsOnce() {
  if (notificationsConfigured) return;
  notificationsConfigured = true;

  // Without this, Expo suppresses alerts/sound while the app is in the
  // foreground by default — we want the tone to play even if the person
  // is sitting right in the app, just not necessarily in that exact chat.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  Notifications.getPermissionsAsync()
    .then(({ status }) => {
      if (status !== "granted") return Notifications.requestPermissionsAsync();
    })
    .catch(() => {});

  // Android 8+ requires a channel to be created before sound will play.
  Notifications.setNotificationChannelAsync("messages", {
    name: "Messages",
    importance: Notifications.AndroidImportance.HIGH,
    sound: "default",
    vibrationPattern: [0, 200, 100, 200],
  }).catch(() => {});
}

function messagePreview(msg: any): string {
  if (msg?.message_body) return String(msg.message_body).slice(0, 120);
  if (msg?.message_type === "image") return "📷 Photo";
  if (msg?.message_type === "voice") return "🎤 Voice message";
  if (msg?.message_type === "file")  return `📎 ${msg?.media_filename || "File"}`;
  return "New message";
}

function notifyNewMessage(msg: any) {
  configureNotificationsOnce();
  const title = msg?.sender_type === "guest" ? "New message from customer" : "New message";
  Notifications.scheduleNotificationAsync({
    content: {
      title,
      body: messagePreview(msg),
      sound: "default",
    },
    trigger: null, // fire immediately
  }).catch(err => console.log("[Socket] notifyNewMessage failed:", err?.message));
}

export const socketService = {

  connect(artisanId: string | number) {
    currentId = artisanId;
    this._startSocket();
    this._watchAppState();
  },

  // NEW: Admin connect — reuses the same socket connection as artisan.
  // A device is either an artisan or an admin in practice, but this is
  // written so it never conflicts if both happen to be set.
  connectAdmin(adminId: string | number) {
    currentAdminId = adminId;
    this._startSocket();
    this._watchAppState();
  },

  // NEW: Guest connect — call this from the guest/customer app (e.g. once a
  // guest session token or phone number is known) so this shared socket
  // actually connects on that device. Without calling this, joinChatRoom()/
  // onChatMessage() below have nothing to attach to and silently do nothing.
  connectGuest(guestId: string | number) {
    currentGuestId = guestId;
    this._startSocket();
    this._watchAppState();
  },

  _startSocket(legacyArtisanId?: string | number) {
    // NOTE: legacyArtisanId kept optional for backward-compat with any
    // internal caller still passing an id positionally; currentId is the
    // source of truth going forward.
    if (legacyArtisanId !== undefined) currentId = legacyArtisanId;

    if (socket && socket.connected) {
      // Socket already up — make sure whichever identity just connected
      // announces itself, without disturbing an existing connection.
      if (currentId)      socket.emit("artisan_online", currentId);
      if (currentAdminId) socket.emit("admin_online", currentAdminId);
      if (currentGuestId) socket.emit("guest_online", currentGuestId);
      return;
    }

    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }

    socket = io(SERVER, {
      transports:           ["websocket"],
      reconnection:         true,
      reconnectionAttempts: Infinity,
      reconnectionDelay:    1000,
      reconnectionDelayMax: 5000,
      timeout:              20000,
      pingTimeout:          60000,
      pingInterval:         25000,
    });

    this._attachResetListeners();

    socket.on("connect", () => {
      console.log("[Socket] Connected:", socket?.id);
      if (currentId)      socket?.emit("artisan_online", currentId);
      if (currentAdminId) socket?.emit("admin_online", currentAdminId); // NEW
      if (currentGuestId) socket?.emit("guest_online", currentGuestId); // NEW
    });

    // ── job_alert: send ack back so server knows it was delivered ──
    socket.on("job_alert", (job: any, ack: any) => {
      console.log("[Socket] job_alert received:", job);
      if (typeof ack === "function") ack();
      callbacks.forEach(cb => cb(job));
    });

    // ── job_taken: another artisan accepted this job — stop beep/popup ──
    socket.on("job_taken", (data: any) => {
      console.log("[Socket] job_taken received:", data);
      jobTakenCallbacks.forEach(cb => cb(data));
    });

    // ── job_accepted: same as job_taken but from job room ──
    socket.on("job_accepted", (data: any) => {
      console.log("[Socket] job_accepted received:", data);
      jobTakenCallbacks.forEach(cb => cb(data));
    });

    // ── job_window_closed: plan window expired — dismiss popup ──
    socket.on("job_window_closed", (data: any) => {
      console.log("[Socket] job_window_closed received:", data);
      jobTakenCallbacks.forEach(cb => cb(data));
    });

    // ── job_alert_reminder: loud re-alert sent during the 10-minute window
    // (server sends 2 of these on top of the initial job_alert) ──
    socket.on("job_alert_reminder", (data: any) => {
      console.log("[Socket] job_alert_reminder received:", data);
      jobAlertReminderCallbacks.forEach(cb => cb(data));
    });

    // ── account_update: admin actions ──
    socket.on("account_update", (update: any) => {
      console.log("[Socket] account_update received:", update);
      accountCallbacks.forEach(cb => cb(update));
    });

    // ── missed job added ──
    socket.on("missedJobAdded", (data: any) => {
      console.log("[Socket] missedJobAdded received:", data);
      missedJobCallbacks.forEach(cb => cb(data));
    });

    socket.on("job_cancelled_by_artisan", (data: any) => {
      console.log("[Socket] job_cancelled_by_artisan:", data);
      jobCancelCallbacks.forEach(cb => cb(data));
    });

    // ── NEW: new_booking — customer booked this artisan ──────────────────
    socket.on("new_booking", (booking: any) => {
      console.log("[Socket] new_booking received:", booking);
      bookingCallbacks.forEach(cb => cb(booking));
    });

    // ── NEW: new_chat_message — real-time chat delivery (admin/support chats) ──
    socket.on("new_chat_message", (msg: any) => {
      console.log("[Socket] new_chat_message received:", msg);
      notifyNewMessage(msg);
      chatCallbacks.forEach(cb => cb(msg));
    });

    // ── NEW: new_conversation_message — real-time delivery for job-scoped
    // customer↔artisan chats (this is what routes/guest.js and routes/artisan.js
    // actually emit when a message is sent in a conversation) ──
    socket.on("new_conversation_message", (msg: any) => {
      console.log("[Socket] new_conversation_message received:", msg);
      notifyNewMessage(msg);
      chatCallbacks.forEach(cb => cb(msg));
    });

    // ── typing: other party's typing status in a joined job room ──
    socket.on("typing", (data: any) => {
      typingCallbacks.forEach(cb => cb(data));
    });

    // ── NEW: message_delivered — relayed by the server once it exists.
    // See the deliveredCallbacks comment above for the exact server addition
    // needed. Safe to leave wired up today: it just never fires until then.
    socket.on("message_delivered", (data: any) => {
      deliveredCallbacks.forEach(cb => cb(data));
    });

    // ── NEW: presence — relayed by the server once it exists. See the
    // presenceCallbacks comment above for the exact server addition needed.
    socket.on("presence", (data: any) => {
      presenceCallbacks.forEach(cb => cb(data));
    });

    // NEW: admin_alert — real-time admin dashboard notifications
    socket.on("admin_alert", (alert: any) => {
      console.log("[Socket] admin_alert received:", alert);
      adminAlertCallbacks.forEach(cb => cb(alert));
    });

    socket.on("disconnect", (reason) => {
      console.log("[Socket] Disconnected:", reason);
    });

    socket.on("connect_error", (err) => {
      console.log("[Socket] Error:", err.message);
    });

    socket.on("reconnect", (attempt) => {
      console.log("[Socket] Reconnected after", attempt, "attempts");
      if (currentId)      socket?.emit("artisan_online", currentId);
      if (currentAdminId) socket?.emit("admin_online", currentAdminId); // NEW
      if (currentGuestId) socket?.emit("guest_online", currentGuestId); // NEW
    });
  },

  _watchAppState() {
    if (appStateSub) return;

    appStateSub = AppState.addEventListener(
      "change",
      (state: AppStateStatus) => {
        if (state === "active" && (currentId || currentAdminId || currentGuestId)) {
          console.log("[Socket] App foregrounded — checking connection...");
          if (!socket || !socket.connected) {
            console.log("[Socket] Reconnecting...");
            this._startSocket();
          } else {
            if (currentId)      socket.emit("artisan_online", currentId);
            if (currentAdminId) socket.emit("admin_online", currentAdminId); // NEW
            if (currentGuestId) socket.emit("guest_online", currentGuestId); // NEW
          }
        }
      }
    );
  },

  disconnect() {
    currentId = null;
    // Only fully tear down the socket if no admin/guest session also needs it
    if (!currentAdminId && !currentGuestId) {
      this._teardown();
    }
  },

  // NEW: Admin disconnect — mirrors artisan disconnect
  disconnectAdmin() {
    currentAdminId = null;
    if (!currentId && !currentGuestId) {
      this._teardown();
    }
  },

  // NEW: Guest disconnect — mirrors artisan/admin disconnect
  disconnectGuest() {
    currentGuestId = null;
    if (!currentId && !currentAdminId) {
      this._teardown();
    }
  },

  // NEW: shared teardown, only runs when no identity is active
  _teardown() {
    if (appStateSub) {
      appStateSub.remove();
      appStateSub = null;
    }
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    callbacks.clear();
    accountCallbacks.clear();
    jobCancelCallbacks.clear();
    jobTakenCallbacks.clear();
    missedJobCallbacks.clear();
    jobAlertReminderCallbacks.clear();
    bookingCallbacks.clear();
    chatCallbacks.clear();
    typingCallbacks.clear();
    adminAlertCallbacks.clear();
    deliveredCallbacks.clear();
    presenceCallbacks.clear();
  },

  onJobAlert(callback: (job: any) => void): () => void {
    callbacks.add(callback);
    return () => callbacks.delete(callback);
  },

  onAccountUpdate(callback: (update: any) => void): () => void {
    accountCallbacks.add(callback);
    return () => accountCallbacks.delete(callback);
  },

  onJobCancelled(callback: (data: any) => void): () => void {
    jobCancelCallbacks.add(callback);
    return () => jobCancelCallbacks.delete(callback);
  },

  onJobTaken(callback: (data: any) => void): () => void {
    jobTakenCallbacks.add(callback);
    return () => jobTakenCallbacks.delete(callback);
  },

  onMissedJobAdded(callback: (data: any) => void): () => void {
    missedJobCallbacks.add(callback);
    return () => missedJobCallbacks.delete(callback);
  },

  onJobAlertReminder(callback: (data: any) => void): () => void {
    jobAlertReminderCallbacks.add(callback);
    return () => jobAlertReminderCallbacks.delete(callback);
  },

  // ── NEW: onNewBooking ─────────────────────────────────────────────────────
  onNewBooking(callback: (booking: any) => void): () => void {
    bookingCallbacks.add(callback);
    return () => bookingCallbacks.delete(callback);
  },

  // ── NEW: joinChatRoom / onChatMessage ─────────────────────────────────────
  joinChatRoom(room: string) {
    if (socket && socket.connected) {
      socket.emit("join_chat_room", room);
    }
  },

  onChatMessage(callback: (msg: any) => void): () => void {
    chatCallbacks.add(callback);
    return () => chatCallbacks.delete(callback);
  },

  // NEW: onAdminAlert — subscribe to real-time admin dashboard alerts
  onAdminAlert(callback: (alert: any) => void): () => void {
    adminAlertCallbacks.add(callback);
    return () => adminAlertCallbacks.delete(callback);
  },

  // ── Typing indicator: emit when this user starts/stops typing, and
  // listen for the other party's typing status in the same job room ──
  emitTyping(jobId: string | number, isTyping: boolean, senderType: "artisan" | "guest" = "artisan") {
    if (socket && socket.connected) {
      socket.emit("typing", { job_id: jobId, typing: isTyping, sender_type: senderType });
    }
  },

  onTyping(callback: (data: { job_id: string | number; sender_type: string; typing: boolean }) => void): () => void {
    typingCallbacks.add(callback);
    return () => typingCallbacks.delete(callback);
  },

  // ── NEW (Zuno Chat message-status spec): delivery ack ────────────────────
  // Call this from the RECIPIENT's screen the moment a message is upserted
  // into state (e.g. inside the onChatMessage handler, right after
  // upsertIncomingMessage). Goes nowhere useful until the server relays it
  // — see the deliveredCallbacks comment near the top of this file.
  emitDelivered(publicId: string, room: string) {
    if (socket && socket.connected) {
      socket.emit("message_delivered", { public_id: publicId, room });
    }
  },

  // Call this from the SENDER's screen to flip a message's tick from
  // single-check to delivered double-check once the server starts relaying.
  onMessageDelivered(callback: (data: { public_id: string; room: string }) => void): () => void {
    deliveredCallbacks.add(callback);
    return () => deliveredCallbacks.delete(callback);
  },

  // ── NEW (Zuno Chat message-status spec): presence ─────────────────────────
  // Subscribe to the other party's online/offline + last-seen changes. Inert
  // until the server broadcasts "presence" — see the presenceCallbacks
  // comment near the top of this file for the exact addition needed.
  onPresence(callback: (data: { user_type: string; user_id: string | number; online: boolean; last_seen: string | null }) => void): () => void {
    presenceCallbacks.add(callback);
    return () => presenceCallbacks.delete(callback);
  },

  // ── Join a job's room by job_id (used for typing + guaranteed message delivery) ──
  joinJobRoom(jobId: string | number) {
    if (socket && socket.connected) {
      socket.emit("job_room", String(jobId));
    }
  },

    // ── Password reset ──────────────────────────────────────────────
  _attachResetListeners() {
    if (!socket) return;
    socket.on("connect", () => {
      if (resetRequestId) socket?.emit("reset_wait", resetRequestId);
      if (adminAuthToken) socket?.emit("admin_auth", adminAuthToken);
    });
    socket.on("reset:new",      (r: any) => resetNewCallbacks.forEach(cb => cb(r)));
    socket.on("reset:resolved", (d: any) => resetResolvedCallbacks.forEach(cb => cb(d)));
    socket.on("reset:approved", () => resetApprovedCallbacks.forEach(cb => cb()));
    socket.on("reset:rejected", () => resetRejectedCallbacks.forEach(cb => cb()));
  },

  // Admin: join the locked room so reset requests arrive live
  authAdmin(token: string) {
    adminAuthToken = token;
    if (!socket) this._startSocket();
    if (socket && socket.connected) socket.emit("admin_auth", token);
  },

  // Artisan (logged out): wait for the admin's decision
  waitForReset(requestId: string) {
    resetRequestId = requestId;
    if (!socket) this._startSocket();
    if (socket && socket.connected) socket.emit("reset_wait", requestId);
  },

  stopWaitingForReset() {
    resetRequestId = null;
    if (!currentId && !currentAdminId && !currentGuestId) this._teardown();
  },

  onResetNew(cb: (req: any) => void): () => void {
    resetNewCallbacks.add(cb);
    return () => resetNewCallbacks.delete(cb);
  },
  onResetResolved(cb: (data: any) => void): () => void {
    resetResolvedCallbacks.add(cb);
    return () => resetResolvedCallbacks.delete(cb);
  },
  onResetApproved(cb: () => void): () => void {
    resetApprovedCallbacks.add(cb);
    return () => resetApprovedCallbacks.delete(cb);
  },
  onResetRejected(cb: () => void): () => void {
    resetRejectedCallbacks.add(cb);
    return () => resetRejectedCallbacks.delete(cb);
  },

  isConnected(): boolean {
    return socket?.connected ?? false;
  },

  emitToggle(artisanId: string | number, status: 0 | 1) {
    if (socket && socket.connected) {
      socket.emit("toggle_availability", { artisan_id: artisanId, status });
    }
  },

};