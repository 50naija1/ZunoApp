// Artisan "Chat" tab. Renders the existing, real MessagesScreen component
// directly inside the (tabs) group so the bottom nav stays visible while
// browsing conversations (per the redesign spec/mockup). This is a
// deliberately different route from the root-level app/chat.tsx used by
// guests/customers — no naming collision, no second chat implementation.
// Opening an individual conversation still uses MessagesScreen's existing
// router.push("/chat/[room]") call, unmodified.
import MessagesScreen from "../../screens/MessagesScreen";

export default function ChatTab() {
  return <MessagesScreen hideClose />;
}