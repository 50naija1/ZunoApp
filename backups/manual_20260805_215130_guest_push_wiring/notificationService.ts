import * as BackgroundFetch from "expo-background-fetch";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";

const API = "https://zuno.ng/api";

const BACKGROUND_FETCH_TASK = "zuno-background-fetch";

// ── How notifications appear when app is in foreground ──────────────────────
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge:  true,
  }),
});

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

// ── Setup push notifications ─────────────────────────────────────────────────
export async function setupPushNotifications(artisanToken: string): Promise<void> {
  if (!Device.isDevice) return;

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
        vibrationPattern:     [0, 500, 200, 500],
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });

      // Urgent channel — also plays beep.wav
      await Notifications.setNotificationChannelAsync("job_alerts_urgent", {
        name:                 "Urgent Job Alerts",
        importance:           Notifications.AndroidImportance.MAX,
        sound:                "beep.wav",
        vibrationPattern:     [0, 500, 200, 500, 200, 500],
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });

      console.log("[Push] Notification channels created with beep sound");
    }

    // ── Get real FCM token ───────────────────────────────────────────────────
    const fcmTokenData = await Notifications.getDevicePushTokenAsync();
    const fcmToken = fcmTokenData.data;
    console.log("[Push] FCM token:", fcmToken?.substring(0, 30), "...");

    // ── Send FCM token to backend ────────────────────────────────────────────
    await fetch(`${API}/artisan/fcm-token`, {
      method:  "POST",
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${artisanToken}`,
      },
      body: JSON.stringify({ fcm_token: fcmToken }),
    });
    console.log("[Push] Token saved to backend");

    // ── Register background fetch ────────────────────────────────────────────
    await registerBackgroundFetch();

  } catch (err) {
    console.log("[Push] Setup error:", err);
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
  onChatMessage?: (conversationPublicId: string) => void
): () => void {

  // User taps notification
  const tapSub = Notifications.addNotificationResponseReceivedListener(response => {
    const data = response.notification.request.content.data as Record<string, unknown>;
    console.log("[Push] Notification tapped:", data);
    
    // Handle broadcast notification tap
    if (data?.type === "broadcast") {
      const broadcastId = data?.broadcast_id as number;
      if (broadcastId) {
        dismissBroadcast(broadcastId);
        console.log("[Push] Broadcast notification tapped and dismissed");
      }
    }

    // Handle chat message notification tap — opens the conversation
    if (data?.type === "chat_message") {
      const conversationPublicId = data?.conversation_public_id as string;
      if (conversationPublicId && onChatMessage) {
        onChatMessage(conversationPublicId);
        console.log("[Push] Chat message notification tapped");
      }
    }
    
    // Handle job alert notification tap
    if (data?.job_id && data?.type !== "chat_message") {
      onJobAlert(String(data.job_id));
      console.log("[Push] Job alert notification tapped");
    }
    
    // Clear notification badge when any notification is tapped
    clearNotificationBadge();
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
  });

  return () => {
    tapSub.remove();
    receiveSub.remove();
    console.log("[Push] Notification listeners removed");
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// ADMIN PUSH NOTIFICATIONS — mirrors setupPushNotifications above, but
// registers the device's FCM token against the admin account instead of
// an artisan account. Nothing above this line is modified.
// ═══════════════════════════════════════════════════════════════════════════
export async function setupAdminPushNotifications(adminToken: string): Promise<void> {
  if (!Device.isDevice) return;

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
        vibrationPattern:     [0, 500, 200, 500],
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
    console.log("[AdminPush] FCM token:", fcmToken?.substring(0, 30), "...");

    // ── Send FCM token to backend — admin endpoint, not artisan ──────────────
    await fetch(`${API}/admin/fcm-token`, {
      method:  "POST",
      headers: {
        "Content-Type":  "application/json",
        "Authorization": `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ fcm_token: fcmToken }),
    });
    console.log("[AdminPush] Token saved to backend");

    // ── Reuse the same background fetch registration ─────────────────────────
    await registerBackgroundFetch();

  } catch (err) {
    console.log("[AdminPush] Setup error:", err);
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