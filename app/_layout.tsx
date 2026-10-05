import { Stack } from "expo-router";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { AuthProvider } from "../services/context";

// This is now a genuine Stack. Chat screens are real Stack.Screen entries,
// siblings of the (tabs) group — not hidden tabs — so router.back() always
// pops back to whatever screen actually pushed the chat, for every role.
export default function RootLayout() {
  return (
    <KeyboardProvider>
      <AuthProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="chat" />
          <Stack.Screen name="chat/[room]" />
          <Stack.Screen name="scheduled" />
          <Stack.Screen name="my-status" />
          <Stack.Screen name="status-insights" />
          <Stack.Screen name="status-views" />
        </Stack>
      </AuthProvider>
    </KeyboardProvider>
  );
}