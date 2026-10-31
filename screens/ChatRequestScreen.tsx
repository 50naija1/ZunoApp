import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, StatusBar, Text, TouchableOpacity, View } from "react-native";

const API = "https://zuno.ng/api";

type Props = {
  requestId: string | null;
  token: string;
  onClose: () => void;
  onAccepted: (conversationPublicId: string | null) => void;
  onNeedPlan: () => void;
};

export default function ChatRequestScreen({ requestId, token, onClose, onAccepted, onNeedPlan }: Props) {
  const [req, setReq] = useState<any>(null);
  const [state, setState] = useState<"loading" | "pending" | "gone" | "error">("loading");
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const endRef = useRef(0);

  const load = async () => {
    if (!requestId) return;
    try {
      const r = await fetch(`${API}/chat-requests/${requestId}`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json();
      if (!r.ok || !d.success) { setState("gone"); setMsg("This chat request is no longer available. Please return to your dashboard."); return; }
      setReq(d.request);
      if (d.request.status === "pending") {
        endRef.current = Date.now() + Number(d.request.seconds_left) * 1000;
        setLeft(Number(d.request.seconds_left));
        setState("pending");
      } else {
        setState("gone");
        setMsg("This chat request is no longer available. Please return to your dashboard.");
      }
    } catch {
      setState("error");
      setMsg("Could not load this request. Check your connection.");
    }
  };

  useEffect(() => { if (requestId) { setState("loading"); setBusy(false); load(); } }, [requestId]);

  useEffect(() => {
    if (state !== "pending") return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((endRef.current - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) { setState("gone"); setMsg("This chat request has expired."); }
    }, 500);
    return () => clearInterval(t);
  }, [state]);

  const act = async (what: "accept" | "reject") => {
    if (busy || !requestId) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/chat-requests/${requestId}/${what}`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json().catch(() => ({}));
      setBusy(false);
      if (r.ok && d.success) {
        if (what === "accept") onAccepted(d.conversation_public_id || null);
        else onClose();
        return;
      }
      if (d.code === "premium_required" || d.code === "premium_expired") { onNeedPlan(); return; }
      setState("gone");
      setMsg(d.message || "This chat request is no longer available. Please return to your dashboard.");
    } catch {
      setBusy(false);
      setMsg("Could not reach the server. Try again.");
    }
  };

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <Modal visible={!!requestId} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#0a0a0a", justifyContent: "center", padding: 24 }}>
        <StatusBar barStyle="light-content" />
        {state === "loading" && <ActivityIndicator color="#f97316" size="large" />}
        {state === "pending" && req && (
          <View>
            <Text style={{ color: "#fff", fontSize: 24, fontWeight: "900", textAlign: "center", marginBottom: 6 }}>New Chat Request</Text>
            <Text style={{ color: "#888", fontSize: 14, textAlign: "center", marginBottom: 22 }}>A customer wants to discuss this service with you.</Text>
            <View style={{ backgroundColor: "#141414", borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#242424", marginBottom: 18 }}>
              <Text style={{ color: "#888", fontSize: 12 }}>CUSTOMER</Text>
              <Text style={{ color: "#fff", fontSize: 17, fontWeight: "800", marginBottom: 12 }}>{req.customer_name || "Customer"}</Text>
              <Text style={{ color: "#888", fontSize: 12 }}>SERVICE</Text>
              <Text style={{ color: "#f97316", fontSize: 16, fontWeight: "700", marginBottom: 12 }}>{req.service || "General"}</Text>
              <Text style={{ color: "#888", fontSize: 12 }}>LOCATION</Text>
              <Text style={{ color: "#fff", fontSize: 16 }}>{req.lga || req.location || "—"}</Text>
            </View>
            <Text style={{ color: left < 15 ? "#ef4444" : "#f97316", fontSize: 32, fontWeight: "900", textAlign: "center", marginBottom: 18 }}>{mm}:{ss} remaining</Text>
            <TouchableOpacity disabled={busy} onPress={() => act("accept")} activeOpacity={0.85}
              style={{ backgroundColor: "#22c55e", borderRadius: 14, paddingVertical: 18, alignItems: "center", marginBottom: 10, opacity: busy ? 0.6 : 1 }}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontWeight: "900", fontSize: 17 }}>Accept Request</Text>}
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={() => act("reject")} activeOpacity={0.85}
              style={{ borderRadius: 14, paddingVertical: 16, alignItems: "center", borderWidth: 1.5, borderColor: "#ef4444", opacity: busy ? 0.6 : 1 }}>
              <Text style={{ color: "#ef4444", fontWeight: "800", fontSize: 16 }}>Reject Request</Text>
            </TouchableOpacity>
            {!!msg && <Text style={{ color: "#ef4444", textAlign: "center", marginTop: 12 }}>{msg}</Text>}
          </View>
        )}
        {(state === "gone" || state === "error") && (
          <View style={{ alignItems: "center" }}>
            <Ionicons name="time-outline" size={52} color="#f97316" />
            <Text style={{ color: "#fff", fontSize: 20, fontWeight: "900", textAlign: "center", marginTop: 14 }}>Request unavailable</Text>
            <Text style={{ color: "#888", fontSize: 14, textAlign: "center", lineHeight: 21, marginTop: 8, marginBottom: 22 }}>{msg}</Text>
            <TouchableOpacity onPress={onClose} activeOpacity={0.85} style={{ alignSelf: "stretch", backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center" }}>
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 16 }}>Back to Dashboard</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
}