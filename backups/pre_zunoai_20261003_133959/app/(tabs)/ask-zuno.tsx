// app/ask-zuno.tsx
//
// Real Expo Router screen for Ask Zuno (previously a <Modal> bottom sheet in
// screens/ZunoAIScreen.tsx). Living directly in app/ — not inside a Modal —
// is what fixes the Android keyboard bug: Modal content on Android renders
// in a separate native window that doesn't reliably resize with the
// keyboard, no matter what KeyboardAvoidingView setting is used. As a real
// route it participates in the Activity's normal resize behavior.
//
// Ask Zuno no longer posts jobs itself — once it has what it needs, it hands
// off to app/post.tsx with autoPost=1, so there's no onPosted callback here
// anymore; the whole screen simply navigates away when it's done.
//
// This route is registered with href:null in app/_layout.tsx's three Tabs
// trees (admin/artisan/customer) so it never appears as a visible tab —
// it's only ever reached via router.push("/ask-zuno").

import { useRouter } from "expo-router";
import { StatusBar } from "react-native";
import ZunoAIChat from "../../screens/ZunoAI/ZunoAIChat";

export default function AskZunoRoute() {
  const router = useRouter();

  return (
    <>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
      <ZunoAIChat onClose={() => router.back()} />
    </>
  );
}