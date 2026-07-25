import { AppState, AppStateStatus } from "react-native";
import { io, Socket } from "socket.io-client";

const SERVER = "https://zuno.ng";

let socket:      Socket | null = null;
let currentId:   string | number | null = null;
let appStateSub: any = null;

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

// ── NEW: Booking callbacks ────────────────────────────────────────────────────
const bookingCallbacks = new Set<(booking: any) => void>();

// ── NEW: Chat message callbacks ───────────────────────────────────────────────
const chatCallbacks = new Set<(msg: any) => void>();

export const socketService = {

  connect(artisanId: string | number) {
    currentId = artisanId;
    this._startSocket(artisanId);
    this._watchAppState();
  },

  _startSocket(artisanId: string | number) {
    if (socket && socket.connected) return;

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

    socket.on("connect", () => {
      console.log("[Socket] Connected:", socket?.id);
      socket?.emit("artisan_online", artisanId);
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
      chatCallbacks.forEach(cb => cb(msg));
    });

    // ── NEW: new_conversation_message — real-time delivery for job-scoped
    // customer↔artisan chats (this is what routes/guest.js and routes/artisan.js
    // actually emit when a message is sent in a conversation) ──
    socket.on("new_conversation_message", (msg: any) => {
      console.log("[Socket] new_conversation_message received:", msg);
      chatCallbacks.forEach(cb => cb(msg));
    });

    socket.on("disconnect", (reason) => {
      console.log("[Socket] Disconnected:", reason);
    });

    socket.on("connect_error", (err) => {
      console.log("[Socket] Error:", err.message);
    });

    socket.on("reconnect", (attempt) => {
      console.log("[Socket] Reconnected after", attempt, "attempts");
      socket?.emit("artisan_online", artisanId);
    });
  },

  _watchAppState() {
    if (appStateSub) return;

    appStateSub = AppState.addEventListener(
      "change",
      (state: AppStateStatus) => {
        if (state === "active" && currentId) {
          console.log("[Socket] App foregrounded — checking connection...");
          if (!socket || !socket.connected) {
            console.log("[Socket] Reconnecting...");
            this._startSocket(currentId);
          } else {
            socket.emit("artisan_online", currentId);
          }
        }
      }
    );
  },

  disconnect() {
    if (appStateSub) {
      appStateSub.remove();
      appStateSub = null;
    }
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    currentId = null;
    callbacks.clear();
    accountCallbacks.clear();
    jobCancelCallbacks.clear();
    jobTakenCallbacks.clear();
    missedJobCallbacks.clear();
    bookingCallbacks.clear();
    chatCallbacks.clear();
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

  isConnected(): boolean {
    return socket?.connected ?? false;
  },

  emitToggle(artisanId: string | number, status: 0 | 1) {
    if (socket && socket.connected) {
      socket.emit("toggle_availability", { artisan_id: artisanId, status });
    }
  },

};