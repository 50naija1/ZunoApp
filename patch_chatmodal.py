#!/usr/bin/env python3
"""
Patch script for ZunoApp post.tsx — swaps the old support-chat ChatModal
for the new job-scoped conversation ChatModal.

Run from inside your ZunoApp project folder (or anywhere above it) in
VS Code's terminal:
    python patch_chatmodal.py
    (or "python3 patch_chatmodal.py" depending on your setup)

It will:
- Search the current directory tree for post.tsx
- Back it up before touching it
- Replace the old ChatModal function with the new one (exact match required —
  aborts if it can't find exactly one match, so it never guesses)
- Replace the old <ChatModal ... /> usage props with the new ones
- Print a clear success/failure report
"""

import os
import shutil
import datetime
import sys

TIMESTAMP = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")

OLD_CHATMODAL = '''// ─── Chat Modal (Customer) ─────────────────────────────────────────────────────
function ChatModal({ visible, onClose, room, socket, senderId, senderName, otherName, otherPhoto }: {
  visible: boolean; onClose: () => void; room: string; socket: any; senderId: number; senderName: string; otherName: string; otherPhoto?: string | null;
}) {
  const [messages, setMessages] = useState<any[]>([]);
  const [input,    setInput]    = useState("");
  const [sending,  setSending]  = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!visible || !room) return;
    fetch(`${API}/chat/messages/${room}`)
      .then(r => r.json())
      .then(d => { if (d.success) setMessages(d.messages || []); })
      .catch(() => {});

    if (socket) {
      socket.emit("join_chat_room", room);
      const handler = (msg: any) => {
        if (msg.room !== room) return;
        // Skip echo of our own message — already shown optimistically on send
        if (msg.sender_type === "user" && msg.sender_id === senderId) return;
        setMessages(prev => [...prev, msg]);
      };
      socket.on("new_chat_message", handler);
      return () => socket.off("new_chat_message", handler);
    }
  }, [visible, room, socket]);

  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  }, [messages]);

  const send = async () => {
    if (!input.trim() || sending) return;
    setSending(true);
    const text = input.trim();
    setInput("");

    // Show the message immediately, don't wait for the socket echo
 // Show the message immediately, don't wait for the socket echo
 const tempMsg = {
  id: `temp_${Date.now()}`,
  sender_type: "user",
  sender_name: senderName,
  sender_id: senderId,
  message: text,
  room,
  created_at: new Date().toISOString(),
};
    setMessages(prev => [...prev, tempMsg]);

    try {
      const res = await fetch(`${API}/chat/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sender_type: "user", sender_name: senderName, sender_id: senderId, message: text, room }),
      });
      const data = await res.json().catch(() => ({}));
      console.log("[Chat Send] status:", res.status, "response:", data);
      if (!res.ok) {
        console.warn("[Chat Send] Server rejected message:", data);
      }
    } catch (err) {
      console.log("[Chat Send] FAILED:", err);
    }
    setSending(false);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={cm.overlay}>
        <View style={cm.sheet}>
          <View style={cm.header}>
  <View style={cm.headerLeft}>
    {otherPhoto
      ? <Image source={{ uri: otherPhoto }} style={cm.headerAvatar} />
      : <View style={cm.headerAvatarFallback}><Text style={cm.headerAvatarInitial}>{otherName?.[0] || "?"}</Text></View>
    }
    <Text style={cm.headerTitle}>{otherName}</Text>
  </View>
  <TouchableOpacity onPress={onClose} style={cm.closeBtn}>
    <Ionicons name="close" size={20} color="#888" />
  </TouchableOpacity>
</View>
          <ScrollView ref={scrollRef} style={cm.messagesArea} contentContainerStyle={{ padding: 14 }}>
            {messages.length === 0 && (
              <Text style={cm.emptyTxt}>No messages yet. Say hello 👋</Text>
            )}
            {messages.map((m: any, i: number) => {
              const isMe = m.sender_type === "user";
              return (
                <View key={m.id ?? i} style={[cm.bubbleRow, isMe && cm.bubbleRowMe]}>
                  <View style={[cm.bubble, isMe ? cm.bubbleMe : cm.bubbleThem]}>
  <Text style={cm.bubbleTxt}>{m.message}</Text>
  <Text style={cm.bubbleTime}>{fmtMsgTime(m.created_at)}</Text>
</View>
                </View>
              );
            })}
          </ScrollView>
          <View style={cm.inputRow}>
            <TextInput
              style={cm.input}
              placeholder="Type a message..."
              placeholderTextColor="#666"
              value={input}
              onChangeText={setInput}
              multiline
            />
            <TouchableOpacity style={cm.sendBtn} onPress={send} disabled={sending || !input.trim()}>
              <Ionicons name="send" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}'''

NEW_CHATMODAL = '''// ─── Chat Modal (Customer) — now backed by the new job-scoped conversation system ──
function ChatModal({ visible, onClose, jobId, clientPhone, socket, otherName, otherPhoto }: {
  visible: boolean; onClose: () => void; jobId: string | number; clientPhone: string;
  socket: any; otherName: string; otherPhoto?: string | null;
}) {
  const [messages,      setMessages]      = useState<any[]>([]);
  const [input,         setInput]         = useState("");
  const [sending,       setSending]       = useState(false);
  const [loading,       setLoading]       = useState(true);
  const [sessionToken,  setSessionToken]  = useState<string | null>(null);
  const [convPublicId,  setConvPublicId]  = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  // On open: silently get a guest session (client already gave us their phone
  // when posting the job) and find this job's conversation.
  useEffect(() => {
    if (!visible || !jobId || !clientPhone) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const accessRes = await fetch(`${API}/guest/access`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: clientPhone }),
        });
        const accessData = await accessRes.json();
        if (!accessData.success || cancelled) { setLoading(false); return; }
        const token = accessData.session_token;
        setSessionToken(token);

        const convRes = await fetch(`${API}/guest/conversations`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const convData = await convRes.json();
        if (cancelled) return;
        const match = (convData.conversations || []).find((c: any) => String(c.job_id) === String(jobId));
        if (!match) { setLoading(false); return; }
        setConvPublicId(match.public_id);

        const msgRes = await fetch(`${API}/guest/conversations/${match.public_id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const msgData = await msgRes.json();
        if (!cancelled && msgData.success) setMessages(msgData.messages || []);

        // Mark as read
        fetch(`${API}/guest/conversations/${match.public_id}/read`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      } catch (e) {
        console.log("[ChatModal] init failed:", e);
      }
      if (!cancelled) setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [visible, jobId, clientPhone]);

  // Live incoming messages via the existing job_' + job_id socket room
  useEffect(() => {
    if (!visible || !socket) return;
    const handler = (msg: any) => {
      if (String(msg.conversation_public_id) !== String(convPublicId)) return;
      if (msg.sender_type === "guest") return; // skip echo of our own optimistic message
      setMessages(prev => [...prev, msg]);
    };
    socket.on("new_conversation_message", handler);
    return () => socket.off("new_conversation_message", handler);
  }, [visible, socket, convPublicId]);

  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  }, [messages]);

  const send = async () => {
    if (!input.trim() || sending || !sessionToken || !convPublicId) return;
    setSending(true);
    const text = input.trim();
    setInput("");

    const tempMsg = {
      public_id: `temp_${Date.now()}`,
      sender_type: "guest",
      message_body: text,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, tempMsg]);

    try {
      await fetch(`${API}/guest/conversations/${convPublicId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ message: text }),
      });
    } catch (err) {
      console.log("[ChatModal] send failed:", err);
    }
    setSending(false);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={cm.overlay}>
        <View style={cm.sheet}>
          <View style={cm.header}>
            <View style={cm.headerLeft}>
              {otherPhoto
                ? <Image source={{ uri: otherPhoto }} style={cm.headerAvatar} />
                : <View style={cm.headerAvatarFallback}><Text style={cm.headerAvatarInitial}>{otherName?.[0] || "?"}</Text></View>
              }
              <Text style={cm.headerTitle}>{otherName}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={cm.closeBtn}>
              <Ionicons name="close" size={20} color="#888" />
            </TouchableOpacity>
          </View>
          {loading ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#f97316" />
            </View>
          ) : (
            <ScrollView ref={scrollRef} style={cm.messagesArea} contentContainerStyle={{ padding: 14 }}>
              {messages.length === 0 && (
                <Text style={cm.emptyTxt}>No messages yet. Say hello 👋</Text>
              )}
              {messages.map((m: any, i: number) => {
                const isMe = m.sender_type === "guest";
                return (
                  <View key={m.public_id ?? i} style={[cm.bubbleRow, isMe && cm.bubbleRowMe]}>
                    <View style={[cm.bubble, isMe ? cm.bubbleMe : cm.bubbleThem]}>
                      <Text style={cm.bubbleTxt}>{m.message_body}</Text>
                      <Text style={cm.bubbleTime}>{fmtMsgTime(m.created_at)}</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}
          <View style={cm.inputRow}>
            <TextInput
              style={cm.input}
              placeholder="Type a message..."
              placeholderTextColor="#666"
              value={input}
              onChangeText={setInput}
              multiline
            />
            <TouchableOpacity style={cm.sendBtn} onPress={send} disabled={sending || !input.trim() || !convPublicId}>
              <Ionicons name="send" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}'''

OLD_USAGE = '''        <ChatModal
  visible={showChat}
  onClose={() => setShowChat(false)}
  room={`job_${acceptedArtisan.job_id}`}
  socket={socketRef.current}
  senderId={clientId}
  senderName={job.name}
  otherName={acceptedArtisan.full_name || "Artisan"}
  otherPhoto={photoUri}
/>'''

NEW_USAGE = '''        <ChatModal
  visible={showChat}
  onClose={() => setShowChat(false)}
  jobId={acceptedArtisan.job_id}
  clientPhone={job.phone}
  socket={socketRef.current}
  otherName={acceptedArtisan.full_name || "Artisan"}
  otherPhoto={photoUri}
/>'''


def find_post_tsx():
    candidates = []
    for root, dirs, files in os.walk(os.getcwd()):
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", ".expo")]
        if "post.tsx" in files:
            candidates.append(os.path.join(root, "post.tsx"))
    return candidates


def main():
    candidates = find_post_tsx()
    if not candidates:
        print("ERROR: Could not find post.tsx anywhere under the current directory.")
        print("Run this script from inside (or above) your ZunoApp project folder,")
        print("or edit this script to hard-code the path.")
        sys.exit(1)
    if len(candidates) > 1:
        print("Found multiple post.tsx files:")
        for i, c in enumerate(candidates):
            print(f"  [{i}] {c}")
        choice = input("Enter the number of the correct one: ").strip()
        path = candidates[int(choice)]
    else:
        path = candidates[0]

    print(f"\nUsing: {path}")

    with open(path, "r", encoding="utf-8") as f:
        content = f.read()

    if OLD_CHATMODAL not in content:
        print("ERROR: Could not find the exact old ChatModal function in this file.")
        print("Nothing was changed. The file may already be patched, or has been edited since.")
        sys.exit(1)
    if content.count(OLD_CHATMODAL) > 1:
        print("ERROR: Found more than one match for the old ChatModal — aborting to avoid ambiguity.")
        sys.exit(1)

    if OLD_USAGE not in content:
        print("ERROR: Could not find the exact old <ChatModal ... /> usage block.")
        print("The function was NOT patched either, so the file is still untouched.")
        sys.exit(1)
    if content.count(OLD_USAGE) > 1:
        print("ERROR: Found more than one match for the usage block — aborting to avoid ambiguity.")
        sys.exit(1)

    backup_path = path + f".backup_{TIMESTAMP}"
    shutil.copy2(path, backup_path)
    print(f"Backed up to: {backup_path}")

    new_content = content.replace(OLD_CHATMODAL, NEW_CHATMODAL, 1)
    new_content = new_content.replace(OLD_USAGE, NEW_USAGE, 1)

    with open(path, "w", encoding="utf-8") as f:
        f.write(new_content)

    print("post.tsx patched successfully.")
    print("  - Replaced the ChatModal function with the new job-scoped version")
    print("  - Replaced the <ChatModal ... /> usage props")
    print("\nNext: run your Expo dev server / rebuild and test the chat button on an accepted job.")


if __name__ == "__main__":
    main()