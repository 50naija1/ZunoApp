// screens/ZunoAIScreen.tsx
//
// Conversational "Ask Zuno" assistant for customers. Understands what
// service they need via zunoAIConversationFlow/zunoAIMatchEngine, then
// posts the job through the EXISTING POST /api/jobs/post endpoint — no
// new job-creation logic, no duplicated backend work. Also offers an
// always-available "Talk to a human" fallback via the existing
// customer_care system (ZunoAIAdminChatModal).

import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Keyboard,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";

import { useZunoCatalog } from "./useZunoCatalog";
import ZunoAIAdminChatModal from "./ZunoAIAdminChatModal";
import {
    buildJobPayload,
    ConversationState,
    createInitialState,
    processMessage,
} from "./zunoAIConversationFlow";

const API = "https://zuno.ng/api";

type ChatMessage = { id: string; from: "user" | "ai"; text: string };

// Extra info conversationFlow doesn't track (plain form fields, not
// something worth "understanding" from free text).
type ContactStage = "none" | "address" | "name" | "phone" | "done";

export default function ZunoAIScreen({
  visible,
  onClose,
  onPosted,
}: {
  visible: boolean;
  onClose: () => void;
  onPosted?: (jobId: string | number) => void;
}) {
  const { categories, cities, flatServices, loading: catalogLoading } = useZunoCatalog();

  const [convState, setConvState] = useState<ConversationState>(createInitialState());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState(false);
  const [error, setError] = useState("");

  const [contactStage, setContactStage] = useState<ContactStage>("none");
  const [streetAddress, setStreetAddress] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const seededRef = useRef(false);

  const [showAdminChat, setShowAdminChat] = useState(false);

  // Reset everything each time the screen opens fresh.
  useEffect(() => {
    if (!visible) return;
    if (seededRef.current) return;
    seededRef.current = true;

    setConvState(createInitialState());
    setMessages([
      { id: "seed", from: "ai", text: "Hi! What do you need help with today?" },
    ]);
    setContactStage("none");
    setStreetAddress("");
    setContactName("");
    setContactPhone("");
    setPosted(false);
    setError("");

    // Best-effort GPS — never blocks the conversation if denied.
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } catch {}
    })();
  }, [visible]);

  useEffect(() => {
    if (!visible) seededRef.current = false;
  }, [visible]);

  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [messages]);

  const addMessage = (from: "user" | "ai", text: string) => {
    setMessages(prev => [...prev, { id: `${Date.now()}_${from}`, from, text }]);
  };

  const send = () => {
    const text = input.trim();
    if (!text || catalogLoading) return;
    setInput("");
    Keyboard.dismiss();
    addMessage("user", text);

    // Contact-info collection happens after the AI's own flow is done.
    if (contactStage !== "none" && contactStage !== "done") {
      handleContactAnswer(text);
      return;
    }

    const result = processMessage(convState, text, flatServices, cities);
    setConvState(result.state);
    addMessage("ai", result.reply);

    if (result.state.stage === "ready_to_post") {
      // Move into the contact-collection stage instead of posting
      // immediately — we still need address/name/phone.
      setTimeout(() => {
        setContactStage("address");
        addMessage("ai", "What's your exact address or street? (e.g. \"15 Admiralty Way, Lekki Phase 1\")");
      }, 300);
    }
  };

  const handleContactAnswer = (text: string) => {
    if (contactStage === "address") {
      setStreetAddress(text);
      setContactStage("name");
      addMessage("ai", "What's your name?");
      return;
    }
    if (contactStage === "name") {
      setContactName(text);
      setContactStage("phone");
      addMessage("ai", "And your phone number?");
      return;
    }
    if (contactStage === "phone") {
      setContactPhone(text);
      setContactStage("done");
      addMessage("ai", "Posting your request now...");
      postJob(text);
      return;
    }
  };

  const postJob = async (phoneJustEntered: string) => {
    setPosting(true);
    setError("");
    try {
      const payload = buildJobPayload(
        convState,
        { name: contactName, phone: phoneJustEntered },
        gpsCoords,
        streetAddress
      );
      const res = await fetch(`${API}/jobs/post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success && !data.job_id && !data.jobId) {
        setError(data.message || "Could not post your job. Please try again.");
        setPosting(false);
        return;
      }
      const jobId = data.job_id || data.jobId || data.job?.id || data.id;
      setPosted(true);
      setPosting(false);
      addMessage("ai", "✅ Job posted! Nearby artisans are being notified now.");
      if (onPosted && jobId) onPosted(jobId);
    } catch {
      setError("Could not connect. Please check your internet and try again.");
      setPosting(false);
    }
  };

  const startOver = () => {
    seededRef.current = false;
    setConvState(createInitialState());
    setMessages([{ id: "seed2", from: "ai", text: "Sure — what do you need help with?" }]);
    setContactStage("none");
    setStreetAddress("");
    setContactName("");
    setContactPhone("");
    setPosted(false);
    setError("");
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={st.overlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={st.sheet}
        >
          <StatusBar barStyle="light-content" />

          <ZunoAIAdminChatModal
            visible={showAdminChat}
            onClose={() => setShowAdminChat(false)}
            phone={contactPhone || undefined}
            location={convState.location ?? undefined}
          />

          <View style={st.header}>
            <View style={st.headerLeft}>
              <View style={st.aiIcon}>
                <Ionicons name="sparkles" size={16} color="#f97316" />
              </View>
              <Text style={st.headerTitle}>Ask Zuno</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <TouchableOpacity onPress={() => setShowAdminChat(true)} style={st.closeBtn}>
                <Ionicons name="headset-outline" size={18} color="#888" />
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} style={st.closeBtn}>
                <Ionicons name="close" size={20} color="#888" />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            ref={scrollRef}
            style={st.messagesArea}
            contentContainerStyle={{ padding: 14, paddingBottom: 24 }}
          >
            {messages.map(m => (
              <View
                key={m.id}
                style={[st.bubbleRow, m.from === "user" && st.bubbleRowMe]}
              >
                <View style={[st.bubble, m.from === "user" ? st.bubbleMe : st.bubbleAi]}>
                  <Text style={st.bubbleTxt}>{m.text}</Text>
                </View>
              </View>
            ))}
            {posting && (
              <View style={[st.bubbleRow]}>
                <View style={[st.bubble, st.bubbleAi]}>
                  <ActivityIndicator color="#f97316" size="small" />
                </View>
              </View>
            )}
            {!!error && <Text style={st.errorTxt}>{error}</Text>}
          </ScrollView>

          {posted ? (
            <View style={st.postedRow}>
              <TouchableOpacity style={st.doneBtn} onPress={onClose} activeOpacity={0.85}>
                <Text style={st.doneBtnTxt}>Done</Text>
              </TouchableOpacity>
              <TouchableOpacity style={st.anotherBtn} onPress={startOver} activeOpacity={0.85}>
                <Text style={st.anotherBtnTxt}>Post Another Job</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={st.inputRow}>
              <TextInput
                style={st.input}
                placeholder={catalogLoading ? "Loading..." : "Type a message..."}
                placeholderTextColor="#666"
                value={input}
                onChangeText={setInput}
                editable={!catalogLoading && !posting}
                onSubmitEditing={send}
                returnKeyType="send"
              />
              <TouchableOpacity
                style={st.sendBtn}
                onPress={send}
                disabled={!input.trim() || catalogLoading || posting}
              >
                <Ionicons name="send" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          )}
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.8)", justifyContent: "flex-end" },
  sheet: { backgroundColor: "#111", borderTopLeftRadius: 24, borderTopRightRadius: 24, height: "85%" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18, borderBottomWidth: 1, borderBottomColor: "#222" },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  aiIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(249,115,22,0.15)", alignItems: "center", justifyContent: "center" },
  headerTitle: { color: "#fff", fontSize: 17, fontWeight: "900" },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center" },
  messagesArea: { flex: 1 },
  bubbleRow: { flexDirection: "row", marginBottom: 10 },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMe: { backgroundColor: "#f97316", borderBottomRightRadius: 4 },
  bubbleAi: { backgroundColor: "#1e1e1e", borderBottomLeftRadius: 4 },
  bubbleTxt: { color: "#fff", fontSize: 15, lineHeight: 21 },
  errorTxt: { color: "#ef4444", fontSize: 13, textAlign: "center", marginTop: 8 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", padding: 12, gap: 10, borderTopWidth: 1, borderTopColor: "#222" },
  input: { flex: 1, backgroundColor: "#1a1a1a", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, color: "#fff", fontSize: 15, maxHeight: 100 },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  postedRow: { flexDirection: "row", gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: "#222" },
  doneBtn: { flex: 1, backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 15, alignItems: "center" },
  doneBtnTxt: { color: "#fff", fontWeight: "900", fontSize: 15 },
  anotherBtn: { flex: 1, borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "#333" },
  anotherBtnTxt: { color: "#888", fontWeight: "700", fontSize: 15 },
});