// app/(tabs)/admin-chat.tsx
// Admin's "Chat" tab — now renders the real Admin Messages monitoring
// screen (customer <-> artisan conversations), not the artisan's own
// MessagesScreen. See screens/AdminMessagesScreen.tsx.
import AdminMessagesScreen from "../../screens/AdminMessagesScreen";

export default function AdminChatTab() {
  return <AdminMessagesScreen />;
}