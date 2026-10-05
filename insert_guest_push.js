const fs = require("fs");

// ── File 1: notificationService.ts — add setupGuestPushNotifications ──
const svcPath = "services/notificationService.ts";
let svc = fs.readFileSync(svcPath, "utf8");

if (svc.includes("setupGuestPushNotifications")) {
  console.error("setupGuestPushNotifications already exists — aborting, no changes made.");
  process.exit(1);
}

const guestPushBlock = `

// ═══════════════════════════════════════════════════════════════════════════
// GUEST PUSH NOTIFICATIONS — mirrors setupPushNotifications above, but
// registers the device'"'"'s FCM token against the guest session instead of
// an artisan account. Nothing above this line is modified.
// ═══════════════════════════════════════════════════════════════════════════
export async function setupGuestPushNotifications(guestSessionToken: string): Promise<void> {
  if (!Device.isDevice) return;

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
        vibrationPattern:     [0, 500, 200, 500],
        lightColor:           "#f97316",
        enableVibrate:        true,
        enableLights:         true,
        showBadge:            true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd:            true,
      });
      console.log("[GuestPush] Notification channel created with beep sound");
    }

    const fcmTokenData = await Notifications.getDevicePushTokenAsync();
    const fcmToken = fcmTokenData.data;
    console.log("[GuestPush] FCM token:", fcmToken?.substring(0, 30), "...");

    await fetch(\`\${API}/guest/push-token\`, {
      method:  "POST",
      headers: {
        "Content-Type":  "application/json",
        "Authorization": \`Bearer \${guestSessionToken}\`,
      },
      body: JSON.stringify({ fcm_token: fcmToken }),
    });
    console.log("[GuestPush] Token saved to backend");

  } catch (err) {
    console.log("[GuestPush] Setup error:", err);
  }
}
`;

svc = svc + guestPushBlock;
fs.writeFileSync(svcPath, svc);
console.log("notificationService.ts: added setupGuestPushNotifications");

// ── File 2: GuestMessagesScreen.tsx — import + connect + register ──
const scrPath = "screens/GuestMessagesScreen.tsx";
let scr = fs.readFileSync(scrPath, "utf8");

if (scr.includes("setupGuestPushNotifications")) {
  console.error("GuestMessagesScreen.tsx already wired — aborting, no changes made.");
  process.exit(1);
}

const importAnchor = `import { socketService } from "../services/socketService";`;
if (!scr.includes(importAnchor)) {
  console.error("Import anchor not found in GuestMessagesScreen.tsx — aborting.");
  process.exit(1);
}
scr = scr.replace(importAnchor, importAnchor + `
import { setupGuestPushNotifications } from "../services/notificationService";`);

const stateAnchor = `  const [error, setError] = useState("");

  const [conversations, setConversations] = useState<any[]>([]);`;
if (!scr.includes(stateAnchor)) {
  console.error("State anchor not found in GuestMessagesScreen.tsx — aborting.");
  process.exit(1);
}
const stateReplacement = `  const [error, setError] = useState("");

  // Bring the shared socket to life for this guest session (it was never
  // called anywhere on the guest side before, which meant real-time chat
  // delivery + the instant beep silently never fired), and register this
  // device for background push so replies still arrive once the app is
  // closed or backgrounded.
  useEffect(() => {
    if (!sessionToken) return;
    socketService.connectGuest(sessionToken);
    setupGuestPushNotifications(sessionToken);
  }, [sessionToken]);

  const [conversations, setConversations] = useState<any[]>([]);`;

scr = scr.replace(stateAnchor, stateReplacement);
fs.writeFileSync(scrPath, scr);
console.log("GuestMessagesScreen.tsx: added connectGuest + push registration");
