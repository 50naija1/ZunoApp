import * as BackgroundFetch from "expo-background-fetch";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { Alert, Linking, Platform } from "react-native";

const API = "https://zuno.ng/api";

const BACKGROUND_FETCH_TASK = "zuno-background-fetch";

// ── Guarded notifee load ─────────────────────────────────────────────────────
// notifee is a native module and cannot load inside Expo Go (SDK 53+), which
// crashes the whole app the moment this file is imported — before any
// function even runs. We detect Expo Go and skip requiring it there;
// everywhere notifee is used below is guarded with `if (notifee)` so those
// calls silently no-op in Expo Go instead of crashing. In a dev-build or
// production APK, appOwnership is never "expo", so notifee loads and behaves
// exactly as before — nothing about real notification behavior changes.
const isExpoGo = Constants.appOwnership === "expo";

let notifee: any = null;
let AndroidStyle: any = { BIGPICTURE: "bigPicture" };
let EventType: any = { PRESS: 1 };

if (!isExpoGo) {
  try {
    const notifeeModule = require("@notifee/react-native");
    notifee = notifeeModule.default;
    AndroidStyle = notifeeModule.AndroidStyle;
    EventType = notifeeModule.EventType;
  } catch (e) {
    console.log("[Push] notifee unavailable:", e);
  }
} else {
  console.log("[Push] Running in Expo Go — notifee disabled for this session");
}

// ── How notifications appear when app is in foreground ──────────────────────
// If the push carries a banner image, we suppress Expo's default text-only
// alert and render it ourselves via notifee instead (see
// displayRichNotification below) — expo-notifications has no way to show
// images on Android.
// Guarded: this runs the instant the file is imported (Expo Router imports
// every app/ file to build its route table, even ones never visited), and
// calling it in Expo Go on Android throws the same "removed from Expo Go"
// error. Skipped there; runs exactly as before in a real dev/production build.
if (!isExpoGo) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as Record<string, unknown>;
      const hasImage = !!data?.image_url;
      return {
        shouldShowAlert: !hasImage,
        shouldPlaySound: true,
        shouldSetBadge:  true,
      };
    },
  });
}

// ── Background task definition ───────────────────────────────────────────────
TaskManager.defineTask(BACKGROUND_FETCH_TASK, async () => {
  console.log("[BGFetch] Background fetch running...");
  return BackgroundFetch.BackgroundFetchResult.NewData;
});

// ── Register background fetch ────────────────────────────────────────────────
async function registerBackgroundFetch() {
  try {
    const status = await BackgroundFetch.getStatusAsync();
    if (
      status === BackgroundFetch.BackgroundFetchStatus.Restricted ||
      status === BackgroundFetch.BackgroundFetchStatus.Denied
    ) {
      console.log("[BGFetch] Background fetch disabled");
      return;
    }
    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_FETCH_TASK);
    if (!isRegistered) {
      await BackgroundFetch.registerTaskAsync(BACKGROUND_FETCH_TASK, {
        minimumInterval: 60,
        stopOnTerminate:  false,
        startOnBoot:      true,
      });
      console.log("[BGFetch] Registered");
    }
  } catch (err) {
    console.log("[BGFetch] Error:", err);
  }
}

// ── Show a Big Picture-style notification via notifee ───────────────────────
// expo-notifications has no way to render images on Android, so when a push
// carries an image_url we display it ourselves instead.
async function displayRichNotification(data: Record<string, unknown>) {
  if (!notifee) {
    console.log("[Push] Skipping rich notification — notifee not available (Expo Go)");
    return;
  }
  try {
    const channelId =
      data?.type === "emergency_services" ? "admin_alerts" :
      data?.type === "schedule_reminder"  ? "schedule_reminders" :
      "job_alerts";
    await notifee.displayNotification({
      title: (data?.title as string) || "Zuno",
      body:  (data?.body as string)  || "",
      android: {
        channelId,
        largeIcon: data?.image_url as string,
        style: {
          type: AndroidStyle.BIGPICTURE,
          picture: data?.image_url as string,
        },
        pressAction: { id: "default" },
        // ⚠️ Confirmed via android/app/src/main/res/drawable-mdpi
        smallIcon: "notification_icon",
      },
      data,
    });
  } catch (e) {
    console.log("[Push] notifee display error:", e);
  }
}

// ── Shared logic for what happens when any notification is tapped ──────────
// Used by both Expo's tap listener (text-only notifications) and notifee's
// tap listener (rich image notifications), so tap behavior is identical
// either way.
function handleNotificationTapData(
  data: Record<string, unknown>,
  onJobAlert: (jobId: string) => void,
  onChatMessage?: (conversationPublicId: string) => void,
  onScheduleReminder?: (scheduleId: string) => void
) {
  if (data?.type === "broadcast") {
    const broadcastId = data?.broadcast_id as number;
    if (broadcastId) {
      dismissBroadcast(broadcastId);
      console.log("[Push] Broadcast notification tapped and dismissed");
    }
  }

  if (data?.deep_link === "external_url" && data?.deep_link_param) {
    Linking.openURL(String(data.deep_link_param)).catch(() => {});
    console.log("[Push] External link notification tapped");
    clearNotificationBadge();
    return;
  }

  if (data?.type === "schedule_reminder") {
    const scheduleId = data?.schedule_id as string;
    if (onScheduleReminder) {
      onScheduleReminder(scheduleId ? String(scheduleId) : "");
      console.log("[Push] Schedule reminder notification tapped");
    }
  } else if (data?.type === "chat_message") {
    const conversationPublicId = data?.conversation_public_id as string;
    if (conversationPublicId && onChatMessage) {
      onChatMessage(conversationPublicId);
      console.log("[Push] Chat message notification tapped");
    }
  } else if (data?.job_id) {
    onJobAlert(String(data.job_id));
    console.log("[Push] Job alert notification tapped");
  }

  clearNotificationBadge();
}

// ── Save FCM token to backend with retry ─────────────────────────────────────
// Retries up to 3 times with a 2-second delay between attempts so a
// temporary network blip at login time doesn't permanently lose the token.
async function saveFcmTokenToBackend(
  endpoint: string,
  bearerToken: string,
  fcmToken: string,
  label: string
): Promise<void> {
  const MAX_ATTEMPTS = 3;
  const RETRY_DELAY_MS = 2000;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type":  "application/json",
          "Authorization": `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({ fcm_token: fcmToken }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        console.log(`[${label}] Token saved to backend ✅`);
        return;
      }
      console.warn(`[${label}] Save attempt ${attempt} — server rejected:`, data?.message);
    } catch (err) {
      console.warn(`[${label}] Save attempt ${attempt} failed:`, err);
    }
    if (attempt < MAX_ATTEMPTS) {
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    }
  }
  console.error(`[${label}] Could not save FCM token after ${MAX_ATTEMPTS} attempts`);
}

// ── Create the schedule-reminder Android channel + matching notifee channel ──
// Separate from "job_alerts" on purpose: it's a distinct notification class
// (a due maintenance reminder, not a live job to accept), and keeping it on
// its own channel means the person can control its volume/DND behavior
// independently from job alerts in their phone's system settings, while
// still defaulting to the same loud beep + bypass-DND behavior.
async function createScheduleReminderChannel() {
  await Notifications.setNotificationChannelAsync("schedule_reminders", {
    name:                 "Scheduled Job Reminders",
    importance:           Notifications.AndroidImportance.MAX,
    sound:                "beep.wav",
    vibrationPattern:     [0, 600, 250, 600, 250, 600], // expo-notifications accepts 0
    lightColor:           "#f97316",
    enableVibrate:        true,
    enableLights:         true,
    showBadge:            true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd:            true,
  });
  if (notifee) {
    await notifee.createChannel({
      id: "schedule_reminders",
      name: "Scheduled Job Reminders",
      importance: 4, // AndroidImportance.HIGH
      vibration: true,
      // FIX: notifee requires all values > 0; replaced leading 0 with 100
      vibrationPattern: [100, 600, 250, 600, 250, 600],
      lights: true,
      lightColor: "#f97316",
    });
  }
  console.log("[Push] schedule_reminders channel created");
}

// ── Setup push notifications ─────────────────────────────────────────────────
export async function setupPushNotifications(artisanToken: string): Promise<void> {
  if (isExpoGo) {
    console.log("[Push] Skipping — remote push unavailable in Expo Go");
    return;
  }
  if (!Device.isDevice) {
    console.log("[Push] Skipping — not a real device (Expo Go or simulator)");
    return;
  }
  if (Platform.OS === "web") return;

  try {
    // ── Request permissions ──────────────────────────────────────────────────
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      console.log("[Push] Permission denied");
      return;
    }

    // ── Android notification channels with beep sound ────────────────────────
    if (Platform.OS === "android") {

      // Main job alert channel — plays beep.wav
      await Notifications.setNotificationChannelAsync("job_alerts", {
        name:                 "Job Alerts",
        importance:           Notifications.AndroidImportance.MAX,
        sound:                "beep.wav",
        vibrationPattern:     [0, 500, 200, 500], // expo-notifications accepts 0
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });

      // Urgent channel — also plays beep.wav
      await Notifications.setNotificationChannelAsync("job_alerts_v2", {
        name:                 "Zuno Job Alerts",
        importance:           Notifications.AndroidImportance.MAX,
        sound:                "zuno_job_alert.wav",
        vibrationPattern:     [0, 500, 200, 500],
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });

      // Urgent channel (old)
      await Notifications.setNotificationChannelAsync("job_alerts_urgent", {
        name:                 "Urgent Job Alerts",
        importance:           Notifications.AndroidImportance.MAX,
        sound:                "beep.wav",
        vibrationPattern:     [0, 500, 200, 500, 200, 500], // expo-notifications accepts 0
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });

      // Matching notifee channel — used for Big Picture image notifications
      if (notifee) {
        await notifee.createChannel({
          id: "job_alerts",
          name: "Job Alerts",
          importance: 4, // AndroidImportance.HIGH
          vibration: true,
          // FIX: notifee requires all values > 0; replaced leading 0 with 100
          vibrationPattern: [100, 500, 200, 500],
          lights: true,
          lightColor: "#f97316",
        });
      }

      console.log("[Push] Notification channels created with beep sound");
    }

    // ── Get real FCM token ───────────────────────────────────────────────────
    const fcmTokenData = await Notifications.getDevicePushTokenAsync();
    const fcmToken = fcmTokenData.data;

    if (!fcmToken) {
      console.error("[Push] getDevicePushTokenAsync returned empty token — check google-services.json in your build");
      return;
    }

    console.log("[Push] FCM token:", fcmToken.substring(0, 30), "...");

    // ── Send FCM token to backend with retry ─────────────────────────────────
    await saveFcmTokenToBackend(
      `${API}/artisan/fcm-token`,
      artisanToken,
      fcmToken,
      "Push"
    );

    // ── Register background fetch ────────────────────────────────────────────
    await registerBackgroundFetch();

  } catch (err) {
    // Log the full error so it's visible in device logs / EAS build logs
    console.error("[Push] Setup error — FCM token was NOT saved:", err);
    // Dev-only popup — __DEV__ is true when running via the Metro dev server
    // (localhost:8081), and automatically false in any real build (APK/AAB),
    // so real users never see this.
    if (__DEV__) {
      Alert.alert("Push Setup Error (dev only)", String(err));
    }
  }
}

// ─── Broadcast Dismissal Tracking ──────────────────────────────────────────────
// Track dismissed broadcasts so they don't re-trigger when cleared from notification tray
let dismissedBroadcastIds = new Set<number>();

export function clearDismissedBroadcasts() {
  dismissedBroadcastIds.clear();
  console.log("[Push] Dismissed broadcasts cleared");
}

// Check if broadcast was already dismissed by user
export function isBroadcastDismissed(broadcastId: number): boolean {
  return dismissedBroadcastIds.has(broadcastId);
}

// Mark broadcast as dismissed (user tapped X or cleared from notification tray)
export function dismissBroadcast(broadcastId: number) {
  dismissedBroadcastIds.add(broadcastId);
  console.log("[Push] Broadcast marked as dismissed:", broadcastId);
}

// Clear notification badge count on all platforms
export async function clearNotificationBadge() {
  try {
    await Notifications.setBadgeCountAsync(0);
    console.log("[Push] Notification badge cleared");
  } catch (err) {
    console.log("[Push] Badge clear error:", err);
  }
}

// ── Listen for notification interactions ─────────────────────────────────────
export function setupNotificationListeners(
  onJobAlert: (jobId: string) => void,
  onChatMessage?: (conversationPublicId: string) => void,
  onScheduleReminder?: (scheduleId: string) => void
): () => void {

  // User taps a normal (text-only) Expo notification
  const tapSub = Notifications.addNotificationResponseReceivedListener(response => {
    const data = response.notification.request.content.data as Record<string, unknown>;
    console.log("[Push] Notification tapped:", data);
    handleNotificationTapData(data, onJobAlert, onChatMessage, onScheduleReminder);
  });

  // Notification arrives while app is in foreground
  const receiveSub = Notifications.addNotificationReceivedListener(notification => {
    const data = notification.request.content.data as Record<string, unknown>;
    console.log("[Push] Foreground notification received:", data);

    // Skip showing dismissed broadcasts (user cleared them before)
    if (data?.type === "broadcast") {
      const broadcastId = data?.broadcast_id as number;
      if (broadcastId && isBroadcastDismissed(broadcastId)) {
        console.log("[Push] Broadcast already dismissed, suppressing re-trigger");
        return;
      }
    }

    // Has a banner image — render it ourselves via notifee since
    // expo-notifications can't show images
    if (data?.image_url) {
      displayRichNotification(data);
    }
  });

  // User taps a rich (image) notifee notification — no-op subscription when
  // notifee isn't available (Expo Go)
  const notifeeTapSub = notifee
    ? notifee.onForegroundEvent(({ type, detail }: any) => {
        if (type === EventType.PRESS) {
          const data = (detail.notification?.data || {}) as Record<string, unknown>;
          console.log("[Push] notifee notification tapped:", data);
          handleNotificationTapData(data, onJobAlert, onChatMessage, onScheduleReminder);
        }
      })
    : () => {};

  return () => {
    tapSub.remove();
    receiveSub.remove();
    notifeeTapSub();
    console.log("[Push] Notification listeners removed");
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN PUSH NOTIFICATIONS — mirrors setupPushNotifications above, but
// registers the device's FCM token against the admin account instead of
// an artisan account. Nothing above this line is modified.
// ═══════════════════════════════════════════════════════════════════════════
export async function setupAdminPushNotifications(adminToken: string): Promise<void> {
  if (isExpoGo) {
    console.log("[AdminPush] Skipping — remote push unavailable in Expo Go");
    return;
  }
  if (!Device.isDevice) {
    console.log("[AdminPush] Skipping — not a real device (Expo Go or simulator)");
    return;
  }
  if (Platform.OS === "web") return;

  try {
    // ── Request permissions ──────────────────────────────────────────────────
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      console.log("[AdminPush] Permission denied");
      return;
    }

    // ── Android notification channel for admin alerts ────────────────────────
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("admin_alerts", {
        name:                 "Admin Alerts",
        importance:           Notifications.AndroidImportance.MAX,
        sound:                "beep.wav",
        vibrationPattern:     [0, 500, 200, 500], // expo-notifications accepts 0
        lightColor:           "#a78bfa",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });
      console.log("[AdminPush] Notification channel created");
    }

    // ── Get real FCM token ───────────────────────────────────────────────────
    const fcmTokenData = await Notifications.getDevicePushTokenAsync();
    const fcmToken = fcmTokenData.data;

    if (!fcmToken) {
      console.error("[AdminPush] getDevicePushTokenAsync returned empty token — check google-services.json in your build");
      return;
    }

    console.log("[AdminPush] FCM token:", fcmToken.substring(0, 30), "...");

    // ── Send FCM token to backend with retry ─────────────────────────────────
    await saveFcmTokenToBackend(
      `${API}/admin/fcm-token`,
      adminToken,
      fcmToken,
      "AdminPush"
    );

    // ── Reuse the same background fetch registration ─────────────────────────
    await registerBackgroundFetch();

  } catch (err) {
    console.error("[AdminPush] Setup error — FCM token was NOT saved:", err);
    if (__DEV__) {
      Alert.alert("Admin Push Setup Error (dev only)", String(err));
    }
  }
}

// ── Admin notification tap listener — opens the relevant job or dashboard ───
export function setupAdminNotificationListeners(
  onJobAlert: (jobId: string) => void
): () => void {
  const tapSub = Notifications.addNotificationResponseReceivedListener(response => {
    const data = response.notification.request.content.data as Record<string, unknown>;
    console.log("[AdminPush] Notification tapped:", data);
    if (data?.job_id) {
      onJobAlert(String(data.job_id));
    }
    clearNotificationBadge();
  });

  return () => {
    tapSub.remove();
    console.log("[AdminPush] Notification listener removed");
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// GUEST PUSH NOTIFICATIONS — mirrors setupPushNotifications above, but
// registers the device's FCM token against the guest session instead of
// an artisan account. Nothing above this line is modified.
// ═══════════════════════════════════════════════════════════════════════════
export async function setupGuestPushNotifications(guestSessionToken: string): Promise<void> {
  if (isExpoGo) {
    console.log("[GuestPush] Skipping — remote push unavailable in Expo Go");
    return;
  }
  if (!Device.isDevice) {
    console.log("[GuestPush] Skipping — not a real device (Expo Go or simulator)");
    return;
  }
  if (Platform.OS === "web") return;

  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== "granted") {
      console.log("[GuestPush] Permission denied");
      return;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("job_alerts", {
        name:                 "Job Alerts",
        importance:           Notifications.AndroidImportance.MAX,
        sound:                "beep.wav",
        vibrationPattern:     [0, 500, 200, 500], // expo-notifications accepts 0
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });
      if (notifee) {
        await notifee.createChannel({
          id: "job_alerts",
          name: "Job Alerts",
          importance: 4, // AndroidImportance.HIGH
          vibration: true,
          // FIX: notifee requires all values > 0; replaced leading 0 with 100
          vibrationPattern: [100, 500, 200, 500],
          lights: true,
          lightColor: "#f97316",
        });
      }
      console.log("[GuestPush] Notification channel created with beep sound");

      // Dedicated loud channel for scheduled-job reminders (guests only —
      // artisans don't receive these).
      await createScheduleReminderChannel();
    }

    const fcmTokenData = await Notifications.getDevicePushTokenAsync();
    const fcmToken = fcmTokenData.data;

    if (!fcmToken) {
      console.error("[GuestPush] getDevicePushTokenAsync returned empty token — check google-services.json in your build");
      return;
    }

    console.log("[GuestPush] FCM token:", fcmToken.substring(0, 30), "...");

    // ── Send FCM token to backend with retry ─────────────────────────────────
    await saveFcmTokenToBackend(
      `${API}/guest/push-token`,
      guestSessionToken,
      fcmToken,
      "GuestPush"
    );

  } catch (err) {
    console.error("[GuestPush] Setup error — FCM token was NOT saved:", err);
    if (__DEV__) {
      Alert.alert("Guest Push Setup Error (dev only)", String(err));
    }
  }
}