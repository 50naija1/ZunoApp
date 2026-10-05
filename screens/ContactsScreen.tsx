import { Ionicons } from "@expo/vector-icons";
import * as Contacts from "expo-contacts";
import { useState } from "react";
import {
    ActivityIndicator,
    FlatList,
    Image,
    Linking,
    Modal,
    Platform,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../services/context";
import { ChatDetailModal } from "./MessagesScreen";

const API = "https://zuno.ng/api";
const INVITE_MESSAGE =
  "Hi,\nI'm using Zuno to get repair jobs and chat with customers.\nDownload Zuno today.\nhttps://zuno.ng/download";

// ─── Types ──────────────────────────────────────────────────────────────────
type PermState = "unasked" | "checking" | "granted" | "denied";

type DeviceContact = {
  id: string;
  name: string;
  phone: string;       // raw, as stored on the phone, first number found
  matchKey: string;     // normalized last-10-digits used for server matching
};

type ZunoMatch = {
  matchKey: string;
  type: "artisan" | "customer";
  id: number | string;
  name: string;
  photo?: string | null;
};

type ContactRow = DeviceContact & {
  zuno?: ZunoMatch;
};

// ─── Phone normalization ───────────────────────────────────────────────────
// Nigerian numbers show up as +234..., 0..., or bare 10-digit — comparing the
// last 10 digits sidesteps format differences between the phone book and
// whatever format numbers are stored in on the server.
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.slice(-10);
}

function mediaFullUrl(path?: string | null) {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return "https://zuno.ng" + path;
}

// ─── Contact row ────────────────────────────────────────────────────────────
function ContactRowItem({ item, onChat, onInvite }: {
  item: ContactRow;
  onChat: (item: ContactRow) => void;
  onInvite: (item: ContactRow) => void;
}) {
  const photoUri = mediaFullUrl(item.zuno?.photo);
  return (
    <TouchableOpacity
      style={cr.row}
      activeOpacity={item.zuno ? 0.7 : 1}
      onPress={item.zuno ? () => onChat(item) : undefined}
    >
      <View style={cr.avatarWrap}>
        {photoUri
          ? <Image source={{ uri: photoUri }} style={cr.avatar} />
          : <View style={[cr.avatar, cr.avatarFallback]}><Text style={cr.avatarInitial}>{(item.name || "?")[0]}</Text></View>
        }
      </View>
      <View style={{ flex: 1 }}>
        <Text style={cr.name} numberOfLines={1}>{item.name}</Text>
        <Text style={cr.phone} numberOfLines={1}>{item.phone}</Text>
      </View>
      {item.zuno ? (
        <View style={cr.onZunoBadge}>
          <Ionicons name="checkmark-circle" size={14} color="#22c55e" />
          <Text style={cr.onZunoTxt}> On Zuno</Text>
        </View>
      ) : (
        <TouchableOpacity style={cr.inviteBtn} onPress={() => onInvite(item)} activeOpacity={0.8}>
          <Text style={cr.inviteTxt}>Invite</Text>
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

// ─── Main Contacts Screen ───────────────────────────────────────────────────
export default function ContactsScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { artisanToken, artisanData } = useAuth();

  const [permState, setPermState] = useState<PermState>("unasked");
  const [loading, setLoading] = useState(false);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activeChat, setActiveChat] = useState<{ room: string; publicId: string; name: string; photo?: string | null } | null>(null);
  const [openingChatFor, setOpeningChatFor] = useState<string | null>(null);

  const requestAndLoad = async () => {
    setPermState("checking");
    setError(null);
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== "granted") {
        setPermState("denied");
        return;
      }
      setPermState("granted");
      setLoading(true);

      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Image],
      });

      const deviceContacts: DeviceContact[] = [];
      const seenKeys = new Set<string>();
      for (const c of data) {
        const rawPhone = c.phoneNumbers?.[0]?.number;
        if (!rawPhone || !c.name) continue;
        const matchKey = normalizePhone(rawPhone);
        if (matchKey.length < 10 || seenKeys.has(matchKey)) continue;
        seenKeys.add(matchKey);
        deviceContacts.push({ id: c.id || matchKey, name: c.name, phone: rawPhone, matchKey });
      }
      deviceContacts.sort((a, b) => a.name.localeCompare(b.name));

      // Match against Zuno users on the server
      let matches: ZunoMatch[] = [];
      try {
        const res = await fetch(`${API}/artisan/contacts/match`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
          body: JSON.stringify({ phones: deviceContacts.map(c => c.matchKey) }),
        });
        const json = await res.json();
        if (json.success && Array.isArray(json.matches)) matches = json.matches;
      } catch {
        // Non-fatal — still show the contact list, just without "On Zuno" badges
        setError("Couldn't check which contacts are on Zuno. Pull to refresh to try again.");
      }
      const matchByKey = new Map(matches.map(m => [m.matchKey, m]));

      setContacts(deviceContacts.map(c => ({ ...c, zuno: matchByKey.get(c.matchKey) })));
    } catch {
      setError("Something went wrong loading your contacts.");
    }
    setLoading(false);
  };

  const openChat = async (item: ContactRow) => {
    if (!item.zuno) return;
    setOpeningChatFor(item.id);
    try {
      const res = await fetch(`${API}/artisan/conversations/direct`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ targetType: item.zuno.type, targetId: item.zuno.id }),
      });
      const json = await res.json();
      if (json.success && json.conversation?.public_id) {
        setActiveChat({
          room: json.conversation.room,
          publicId: json.conversation.public_id,
          name: item.zuno.name || item.name,
          photo: item.zuno.photo,
        });
      } else {
        setError(json.message || "Couldn't start this chat. Try again.");
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    }
    setOpeningChatFor(null);
  };

  const invite = (item: ContactRow) => {
    const body = encodeURIComponent(INVITE_MESSAGE);
    const url = Platform.OS === "ios" ? `sms:${item.phone}&body=${body}` : `sms:${item.phone}?body=${body}`;
    Linking.openURL(url).catch(() => {});
  };

  const filtered = contacts.filter(c => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return c.name.toLowerCase().includes(q) || c.phone.includes(q);
  });
  const onZunoCount = contacts.filter(c => !!c.zuno).length;

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.root}>
        <StatusBar barStyle="light-content" />

        {activeChat && (
          <ChatDetailModal
            visible={!!activeChat}
            onClose={() => setActiveChat(null)}
            room={activeChat.room}
            jobId={activeChat.room}
            publicId={activeChat.publicId}
            artisanToken={artisanToken || ""}
            senderId={artisanData?.id || 0}
            senderName={artisanData?.full_name || "Artisan"}
            otherName={activeChat.name}
            otherPhoto={activeChat.photo}
          />
        )}

        <View style={[s.header, { paddingTop: insets.top + 10 }]}>
          <Text style={s.headerTitle}>Contacts</Text>
          <TouchableOpacity style={s.iconBtn} onPress={onClose} activeOpacity={0.8}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
        </View>

        {permState === "unasked" && (
          <View style={s.permBox}>
            <View style={s.permIconWrap}>
              <Ionicons name="people" size={40} color="#f97316" />
            </View>
            <Text style={s.permTitle}>Allow Zuno to access your contacts?</Text>
            <Text style={s.permSub}>
              See which of your contacts are already on Zuno and chat with them directly — like WhatsApp. Zuno only checks phone numbers against registered users; your contact list is never stored.
            </Text>
            <TouchableOpacity style={s.permAllowBtn} onPress={requestAndLoad} activeOpacity={0.85}>
              <Text style={s.permAllowTxt}>Allow</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.permNotNowBtn} onPress={onClose} activeOpacity={0.85}>
              <Text style={s.permNotNowTxt}>Not Now</Text>
            </TouchableOpacity>
          </View>
        )}

        {permState === "checking" && (
          <View style={s.centerBox}>
            <ActivityIndicator color="#f97316" size="large" />
          </View>
        )}

        {permState === "denied" && (
          <View style={s.permBox}>
            <Ionicons name="lock-closed" size={40} color="#ef4444" />
            <Text style={s.permTitle}>Contacts access is off</Text>
            <Text style={s.permSub}>
              Zuno can't see which of your contacts are on the app until you allow contacts access in your phone settings.
            </Text>
            <TouchableOpacity style={s.permAllowBtn} onPress={() => Linking.openSettings()} activeOpacity={0.85}>
              <Text style={s.permAllowTxt}>Open Settings</Text>
            </TouchableOpacity>
          </View>
        )}

        {permState === "granted" && (
          <>
            <View style={s.searchBar}>
              <Ionicons name="search" size={16} color="#666" />
              <TextInput
                style={s.searchInput}
                placeholder="Search contacts..."
                placeholderTextColor="#666"
                value={search}
                onChangeText={setSearch}
              />
            </View>

            {!loading && contacts.length > 0 && (
              <Text style={s.summaryTxt}>{onZunoCount} of {contacts.length} contacts are on Zuno</Text>
            )}

            {!!error && (
              <View style={s.errorBanner}>
                <Ionicons name="alert-circle-outline" size={14} color="#f59e0b" />
                <Text style={s.errorTxt}>  {error}</Text>
              </View>
            )}

            {loading ? (
              <View style={s.centerBox}>
                <ActivityIndicator color="#f97316" size="large" />
                <Text style={s.loadingTxt}>Loading your contacts…</Text>
              </View>
            ) : (
              <FlatList
                data={filtered}
                keyExtractor={item => item.id}
                renderItem={({ item }) => (
                  <ContactRowItem
                    item={item}
                    onChat={openChat}
                    onInvite={invite}
                  />
                )}
                contentContainerStyle={{ paddingBottom: 40 }}
                ListEmptyComponent={
                  <View style={s.centerBox}>
                    <Text style={s.emptyTxt}>
                      {search.trim() ? "No contacts match your search." : "No contacts with phone numbers found."}
                    </Text>
                  </View>
                }
              />
            )}

            {openingChatFor && (
              <View style={s.openingOverlay}>
                <ActivityIndicator color="#f97316" size="large" />
              </View>
            )}
          </>
        )}
      </View>
    </Modal>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:          { flex: 1, backgroundColor: "#0a0a0a" },
  header:        { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  headerTitle:   { color: "#fff", fontSize: 20, fontWeight: "800" },
  iconBtn:       { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  permBox:       { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 12 },
  permIconWrap:  { width: 84, height: 84, borderRadius: 42, backgroundColor: "rgba(249,115,22,0.12)", alignItems: "center", justifyContent: "center", marginBottom: 8 },
  permTitle:     { color: "#fff", fontSize: 18, fontWeight: "800", textAlign: "center" },
  permSub:       { color: "#888", fontSize: 13, textAlign: "center", lineHeight: 20, marginBottom: 10 },
  permAllowBtn:  { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 15, paddingHorizontal: 40, width: "100%", alignItems: "center" },
  permAllowTxt:  { color: "#fff", fontWeight: "800", fontSize: 15 },
  permNotNowBtn: { paddingVertical: 12 },
  permNotNowTxt: { color: "#666", fontSize: 14, fontWeight: "600" },
  centerBox:     { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 60 },
  loadingTxt:    { color: "#666", fontSize: 13 },
  emptyTxt:      { color: "#666", fontSize: 13 },
  searchBar:     { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#161616", borderRadius: 12, marginHorizontal: 16, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: "#222" },
  searchInput:   { flex: 1, color: "#fff", fontSize: 14 },
  summaryTxt:    { color: "#555", fontSize: 12, marginHorizontal: 16, marginTop: 10, marginBottom: 4 },
  errorBanner:   { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(245,158,11,0.1)", marginHorizontal: 16, marginTop: 8, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: "rgba(245,158,11,0.25)" },
  errorTxt:      { color: "#f59e0b", fontSize: 12, flex: 1 },
  openingOverlay:{ ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
});

const cr = StyleSheet.create({
  row:            { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#161616" },
  avatarWrap:     { position: "relative" },
  avatar:         { width: 46, height: 46, borderRadius: 23 },
  avatarFallback: { backgroundColor: "#222", alignItems: "center", justifyContent: "center" },
  avatarInitial:  { color: "#fff", fontWeight: "800", fontSize: 16 },
  name:           { color: "#fff", fontWeight: "700", fontSize: 15 },
  phone:          { color: "#888", fontSize: 12, marginTop: 2 },
  onZunoBadge:    { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(34,197,94,0.12)", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: "rgba(34,197,94,0.3)" },
  onZunoTxt:      { color: "#22c55e", fontSize: 12, fontWeight: "700" },
  inviteBtn:      { backgroundColor: "#f97316", borderRadius: 12, paddingHorizontal: 14, paddingVertical: 7 },
  inviteTxt:      { color: "#fff", fontSize: 12, fontWeight: "800" },
});