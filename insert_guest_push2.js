const fs = require("fs");
const scrPath = "screens/GuestMessagesScreen.tsx";
let scr = fs.readFileSync(scrPath, "utf8");

if (scr.includes("setupGuestPushNotifications")) {
  console.error("GuestMessagesScreen.tsx already wired — aborting, no changes made.");
  process.exit(1);
}

const eol = scr.includes("\r\n") ? "\r\n" : "\n";

function replaceOnce(anchor, buildInsertion) {
  const count = scr.split(anchor).length - 1;
  if (count !== 1) {
    console.error(`Anchor not found exactly once (found ${count}): ${anchor}`);
    process.exit(1);
  }
  scr = scr.replace(anchor, anchor + buildInsertion(eol));
}

// 1. Import
replaceOnce(
  `import { socketService } from "../services/socketService";`,
  (eol) => eol + `import { setupGuestPushNotifications } from "../services/notificationService";`
);

// 2. Connect + register, right after the error state line
replaceOnce(
  `const [error, setError] = useState("");`,
  (eol) => eol + eol +
    `  // Bring the shared socket to life for this guest session (it was never` + eol +
    `  // called anywhere on the guest side before, which meant real-time chat` + eol +
    `  // delivery + the instant beep silently never fired), and register this` + eol +
    `  // device for background push so replies still arrive once the app is` + eol +
    `  // closed or backgrounded.` + eol +
    `  useEffect(() => {` + eol +
    `    if (!sessionToken) return;` + eol +
    `    socketService.connectGuest(sessionToken);` + eol +
    `    setupGuestPushNotifications(sessionToken);` + eol +
    `  }, [sessionToken]);`
);

fs.writeFileSync(scrPath, scr);
console.log("GuestMessagesScreen.tsx: added import + connectGuest + push registration");
