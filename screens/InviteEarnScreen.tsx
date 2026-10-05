import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Clipboard, Linking,
  Modal, RefreshControl, ScrollView, Share, StatusBar,
  StyleSheet, Text, TouchableOpacity, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API = "https://zuno.ng/api";

// ─── Types ─────────────────────────────────────────────────────────────────
type ReferralRow = {
  id: number;
  referred_artisan_name: string;
  referred_artisan_lga: string;
  state: "PENDING" | "JOB_ACCEPTED" | "COMPLETED" | "FRAUD_REVIEW" | "REVERSED" | "CANCELLED" | "REJECTED";
  reward_amount: number;
  job_id: number | null;
  customer_rating: number | null;
  created_at: string;
};

type ReferralsMeResponse = {
  success: boolean;
  referralCode: string;
  referralLink: string;
  stats: { total: number; pending: number; jobAccepted: number; completed: number };
  earnings: { available: number; pending: number; lifetime: number };
  referrals: ReferralRow[];
};

type WalletResponse = {
  success: boolean;
  wallet: { available_balance: number; pending_balance: number; lifetime_earned: number; lifetime_withdrawn: number };
};

const MIN_WITHDRAWAL = 5000; // mirrors referral_campaigns.minimum_withdrawal default; server is the real authority

// ─── Status badge helper ─────────────────────────────────────────────────────
function statusMeta(state: ReferralRow["state"]) {
  switch (state) {
    case "PENDING":       return { dot: "#ef4444", label: "PENDING",       sub: "No qualifying job yet",              color: "#ef4444" };
    case "JOB_ACCEPTED":  return { dot: "#eab308", label: "JOB ACCEPTED",  sub: "Awaiting job completion",            color: "#eab308" };
    case "COMPLETED":     return { dot: "#22c55e", label: "COMPLETED",     sub: "First Zuno job completed",           color: "#22c55e" };
    case "FRAUD_REVIEW":  return { dot: "#888",    label: "UNDER REVIEW",  sub: "Reward temporarily on hold",         color: "#888" };
    case "REVERSED":      return { dot: "#888",    label: "REVERSED",      sub: "Reward was reversed",                color: "#888" };
    default:               return { dot: "#555",    label: state,          sub: "",                                   color: "#555" };
  }
}

function fmtNaira(n: number) {
  return "\u20a6" + Number(n || 0).toLocaleString();
}

// ─── Referral Card ───────────────────────────────────────────────────────────
function ReferralCard({ row }: { row: ReferralRow }) {
  const meta = statusMeta(row.state);
  const isCompleted = row.state === "COMPLETED";
  return (
    <View style={rc.card}>
      <View style={rc.topRow}>
        <View style={rc.avatar}><Ionicons name="person" size={18} color="#888" /></View>
        <View style={{ flex: 1 }}>
          <Text style={rc.name}>{row.referred_artisan_name}</Text>
          <Text style={rc.lga}>{row.referred_artisan_lga || "Lagos"}</Text>
        </View>
      </View>
      <View style={rc.statusRow}>
        <View style={[rc.dot, { backgroundColor: meta.dot }]} />
        <Text style={[rc.statusTxt, { color: meta.color }]}>{meta.label}</Text>
      </View>
      <Text style={rc.subTxt}>{meta.sub}</Text>
      <View style={rc.bottomRow}>
        <View>
          <Text style={rc.rewardLabel}>{isCompleted ? "Reward earned" : "Potential reward"}</Text>
          <Text style={[rc.rewardAmt, isCompleted && { color: "#22c55e" }]}>
            {isCompleted ? "+" : ""}{fmtNaira(row.reward_amount)}
          </Text>
        </View>
        {row.job_id && <Text style={rc.jobId}>Job #{row.job_id}</Text>}
      </View>
      {row.customer_rating != null && (
        <Text style={rc.ratingTxt}>Customer rating: {"\u2605".repeat(Math.round(row.customer_rating))}</Text>
      )}
    </View>
  );
}

// ─── Invite / Share sub-screen ────────────────────────────────────────────────
function InviteShareScreen({ code, link, onClose }: { code: string; link: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const copy = (which: "code" | "link") => {
    Clipboard.setString(which === "code" ? code : link);
    setCopied(which);
    setTimeout(() => setCopied(null), 1800);
  };

  const shareMessage =
    `I'm inviting you to join Zuno as an artisan. Zuno helps customers find and book trusted service providers. ` +
    `Join through my referral and start receiving genuine service requests.\n\nDownload Zuno: ${link}`;

  const shareWhatsApp = () => {
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(shareMessage)}`);
  };
  const shareGeneral = () => {
    Share.share({ message: shareMessage }).catch(() => {});
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={sh.overlay}>
        <View style={[sh.sheet, { paddingTop: 20 }]}>
          <View style={sh.handle} />
          <View style={sh.headerRow}>
            <Text style={sh.title}>Invite & Earn</Text>
            <TouchableOpacity onPress={onClose} style={sh.closeBtn}><Ionicons name="close" size={20} color="#888" /></TouchableOpacity>
          </View>
          <Text style={sh.hero}>
            Bring quality artisans to Zuno. Earn {fmtNaira(4000)} when your referred artisan completes their first
            qualifying Zuno job.
          </Text>

          <Text style={sh.fieldLabel}>YOUR CODE</Text>
          <TouchableOpacity style={sh.codeBox} onPress={() => copy("code")} activeOpacity={0.8}>
            <Text style={sh.codeTxt}>{code}</Text>
            <Text style={sh.copyTxt}>{copied === "code" ? "Copied!" : "Copy"}</Text>
          </TouchableOpacity>

          <Text style={sh.fieldLabel}>REFERRAL LINK</Text>
          <TouchableOpacity style={sh.linkBox} onPress={() => copy("link")} activeOpacity={0.8}>
            <Text style={sh.linkTxt} numberOfLines={1}>{link}</Text>
            <Text style={sh.copyTxt}>{copied === "link" ? "Copied!" : "Copy"}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={sh.waBtn} onPress={shareWhatsApp} activeOpacity={0.85}>
            <Ionicons name="logo-whatsapp" size={20} color="#fff" />
            <Text style={sh.waBtnTxt}>Share on WhatsApp</Text>
          </TouchableOpacity>
          <TouchableOpacity style={sh.shareBtn} onPress={shareGeneral} activeOpacity={0.85}>
            <Ionicons name="share-social" size={18} color="#FF6B00" />
            <Text style={sh.shareBtnTxt}>Share via other apps</Text>
          </TouchableOpacity>

          <Text style={[sh.disclaimer, { marginBottom: insets.bottom + 8 }]}>
            Zuno does not guarantee jobs or income for referred artisans.
          </Text>
        </View>
      </View>
    </Modal>
  );
}

// ─── Withdraw sub-screen ───────────────────────────────────────────────────────
function WithdrawSheet({ token, availableBalance, onClose, onSuccess }: {
  token: string; availableBalance: number; onClose: () => void; onSuccess: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const amt = Number(amount);
    if (!amt || amt <= 0) { setError("Enter a valid amount."); return; }
    if (amt < MIN_WITHDRAWAL) { setError(`Minimum withdrawal is ${fmtNaira(MIN_WITHDRAWAL)}.`); return; }
    if (amt > availableBalance) { setError("Amount exceeds your available balance."); return; }
    if (!bankName.trim() || !accountNumber.trim() || !accountName.trim()) {
      setError("Fill in all bank details."); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API}/artisan/withdrawals`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          amount: amt, bank_name: bankName.trim(),
          account_number: accountNumber.trim(), account_name: accountName.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        onSuccess();
        onClose();
      } else {
        setError(json.message || "Could not submit withdrawal.");
      }
    } catch {
      setError("Could not connect. Check your internet.");
    }
    setSubmitting(false);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={sh.overlay}>
        <View style={[sh.sheet, { paddingTop: 20 }]}>
          <View style={sh.handle} />
          <View style={sh.headerRow}>
            <Text style={sh.title}>Withdraw</Text>
            <TouchableOpacity onPress={onClose} style={sh.closeBtn}><Ionicons name="close" size={20} color="#888" /></TouchableOpacity>
          </View>

          <Text style={sh.fieldLabel}>AVAILABLE BALANCE</Text>
          <Text style={{ color: "#22c55e", fontSize: 22, fontWeight: "900", marginBottom: 18 }}>
            {fmtNaira(availableBalance)}
          </Text>

          <Text style={sh.fieldLabel}>AMOUNT</Text>
          <TextInput
            style={wd.input}
            placeholder={`Min ${fmtNaira(MIN_WITHDRAWAL)}`}
            placeholderTextColor="#666"
            keyboardType="number-pad"
            value={amount}
            onChangeText={setAmount}
          />

          <Text style={sh.fieldLabel}>BANK NAME</Text>
          <TextInput style={wd.input} placeholder="e.g. GTBank" placeholderTextColor="#666" value={bankName} onChangeText={setBankName} />

          <Text style={sh.fieldLabel}>ACCOUNT NUMBER</Text>
          <TextInput
            style={wd.input}
            placeholder="10-digit account number"
            placeholderTextColor="#666"
            keyboardType="number-pad"
            maxLength={10}
            value={accountNumber}
            onChangeText={(v) => setAccountNumber(v.replace(/[^0-9]/g, ""))}
          />

          <Text style={sh.fieldLabel}>ACCOUNT NAME</Text>
          <TextInput style={wd.input} placeholder="Name on the account" placeholderTextColor="#666" value={accountName} onChangeText={setAccountName} />

          {!!error && <Text style={wd.error}>{error}</Text>}

          <TouchableOpacity style={[wd.submitBtn, submitting && { opacity: 0.6 }]} onPress={submit} disabled={submitting} activeOpacity={0.85}>
            {submitting ? <ActivityIndicator color="#fff" /> : <Text style={wd.submitTxt}>Request Withdrawal</Text>}
          </TouchableOpacity>

          <Text style={[sh.disclaimer, { marginBottom: insets.bottom + 8 }]}>
            Withdrawals are processed manually within 24-48 hours.
          </Text>
        </View>
      </View>
    </Modal>
  );
}

// ─── Main Invite & Earn Screen ────────────────────────────────────────────────
export default function InviteEarnScreen({ visible, onClose, token }: {
  visible: boolean; onClose: () => void; token: string;
}) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<ReferralsMeResponse | null>(null);
  const [wallet, setWallet] = useState<WalletResponse["wallet"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [refRes, walletRes] = await Promise.all([
        fetch(`${API}/artisan/referrals/me`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API}/artisan/wallet`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const refJson = await refRes.json();
      const walletJson = await walletRes.json();
      if (refJson.success) setData(refJson);
      else setError(refJson.message || "Could not load your referrals.");
      if (walletJson.success) setWallet(walletJson.wallet);
    } catch {
      setError("Could not connect. Check your internet.");
    }
  }, [token]);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    fetchData().finally(() => setLoading(false));
  }, [visible, fetchData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  if (!visible) return null;

  return (
    <Modal visible transparent={false} animationType="slide" onRequestClose={onClose}>
      <View style={m.root}>
        <StatusBar barStyle="light-content" backgroundColor="#FF6B00" />
        <View style={[m.topBar, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={onClose} style={m.backBtn}>
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={m.topBarTitle}>Invite & Earn</Text>
          <View style={{ width: 36 }} />
        </View>

        {loading ? (
          <View style={m.centerFill}><ActivityIndicator color="#FF6B00" size="large" /></View>
        ) : error ? (
          <View style={m.centerFill}>
            <Ionicons name="cloud-offline" size={40} color="#555" />
            <Text style={m.errorTxt}>{error}</Text>
            <TouchableOpacity style={m.retryBtn} onPress={() => { setLoading(true); fetchData().finally(() => setLoading(false)); }}>
              <Text style={m.retryTxt}>Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{ paddingBottom: 40 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FF6B00" />}
          >
            {/* Hero */}
            <View style={m.hero}>
              <Text style={m.heroAmt}>{fmtNaira(4000)}</Text>
              <Text style={m.heroSub}>per successful artisan referral</Text>
            </View>

            {/* Earnings */}
            <View style={m.earningsCard}>
              <View style={m.earningsRow}>
                <View style={m.earningsCol}>
                  <Text style={m.earningsLabel}>Available</Text>
                  <Text style={m.earningsAvailable}>{fmtNaira(wallet?.available_balance ?? data?.earnings.available ?? 0)}</Text>
                </View>
                <View style={m.earningsDivider} />
                <View style={m.earningsCol}>
                  <Text style={m.earningsLabel}>Potential (pending)</Text>
                  <Text style={m.earningsPending}>{fmtNaira(data?.earnings.pending || 0)}</Text>
                </View>
              </View>
            </View>

            {/* Invite / Withdraw buttons */}
            <View style={{ flexDirection: "row", gap: 10, marginHorizontal: 16, marginTop: 14 }}>
              <TouchableOpacity style={[m.inviteBtn, { flex: 1, marginHorizontal: 0, marginTop: 0 }]} onPress={() => setShowInvite(true)} activeOpacity={0.85}>
                <Ionicons name="person-add" size={18} color="#fff" />
                <Text style={m.inviteBtnTxt}>Invite Artisan</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[m.withdrawBtn, (!wallet || wallet.available_balance < MIN_WITHDRAWAL) && m.withdrawBtnDisabled]}
                onPress={() => setShowWithdraw(true)}
                disabled={!wallet || wallet.available_balance < MIN_WITHDRAWAL}
                activeOpacity={0.85}
              >
                <Ionicons name="wallet-outline" size={18} color="#FF6B00" />
                <Text style={m.withdrawBtnTxt}>Withdraw</Text>
              </TouchableOpacity>
            </View>

            {/* Summary cards */}
            <View style={m.summaryRow}>
              <View style={m.summaryCard}>
                <View style={[m.summaryDot, { backgroundColor: "#ef4444" }]} />
                <Text style={m.summaryNum}>{data?.stats.pending || 0}</Text>
                <Text style={m.summaryLbl}>Pending</Text>
              </View>
              <View style={m.summaryCard}>
                <View style={[m.summaryDot, { backgroundColor: "#eab308" }]} />
                <Text style={m.summaryNum}>{data?.stats.jobAccepted || 0}</Text>
                <Text style={m.summaryLbl}>Job Accepted</Text>
              </View>
              <View style={m.summaryCard}>
                <View style={[m.summaryDot, { backgroundColor: "#22c55e" }]} />
                <Text style={m.summaryNum}>{data?.stats.completed || 0}</Text>
                <Text style={m.summaryLbl}>Completed</Text>
              </View>
            </View>

            {/* Referral list */}
            <View style={m.listSection}>
              <Text style={m.listTitle}>Your Referrals ({data?.stats.total || 0})</Text>
              {(!data?.referrals || data.referrals.length === 0) ? (
                <View style={m.emptyBox}>
                  <Text style={m.emptyEmoji}>👥</Text>
                  <Text style={m.emptyTxt}>No referrals yet. Tap "Invite Artisan" to get started.</Text>
                </View>
              ) : (
                data.referrals.map((row) => <ReferralCard key={row.id} row={row} />)
              )}
            </View>
          </ScrollView>
        )}

        {showInvite && data && (
          <InviteShareScreen code={data.referralCode} link={data.referralLink} onClose={() => setShowInvite(false)} />
        )}
        {showWithdraw && (
          <WithdrawSheet
            token={token}
            availableBalance={wallet?.available_balance ?? 0}
            onClose={() => setShowWithdraw(false)}
            onSuccess={() => fetchData()}
          />
        )}
      </View>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const m = StyleSheet.create({
  root:            { flex: 1, backgroundColor: "#0a0a0a" },
  topBar:          { backgroundColor: "#FF6B00", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingBottom: 16 },
  backBtn:         { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  topBarTitle:     { color: "#fff", fontSize: 18, fontWeight: "900" },
  centerFill:      { flex: 1, alignItems: "center", justifyContent: "center", padding: 30, gap: 12 },
  errorTxt:        { color: "#888", fontSize: 14, textAlign: "center" },
  retryBtn:        { backgroundColor: "#FF6B00", borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12, marginTop: 6 },
  retryTxt:        { color: "#fff", fontWeight: "800" },
  hero:            { alignItems: "center", paddingVertical: 26, backgroundColor: "#161616", margin: 16, borderRadius: 20, borderWidth: 1, borderColor: "#222" },
  heroAmt:         { color: "#FF6B00", fontSize: 34, fontWeight: "900" },
  heroSub:         { color: "#888", fontSize: 13, marginTop: 4 },
  earningsCard:    { backgroundColor: "#161616", marginHorizontal: 16, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#222" },
  earningsRow:     { flexDirection: "row", alignItems: "center" },
  earningsCol:     { flex: 1, alignItems: "center" },
  earningsDivider: { width: 1, height: 36, backgroundColor: "#2a2a2a" },
  earningsLabel:   { color: "#888", fontSize: 11, fontWeight: "700", marginBottom: 4 },
  earningsAvailable:{ color: "#22c55e", fontSize: 20, fontWeight: "900" },
  earningsPending: { color: "#FFC107", fontSize: 20, fontWeight: "900" },
  inviteBtn:       { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#FF6B00", marginHorizontal: 16, marginTop: 14, borderRadius: 14, paddingVertical: 15 },
  inviteBtnTxt:    { color: "#fff", fontWeight: "900", fontSize: 15 },
  withdrawBtn:     { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#161616", borderWidth: 1.5, borderColor: "#FF6B00", borderRadius: 14, paddingVertical: 15 },
  withdrawBtnDisabled: { borderColor: "#333", opacity: 0.5 },
  withdrawBtnTxt:  { color: "#FF6B00", fontWeight: "900", fontSize: 15 },
  summaryRow:      { flexDirection: "row", gap: 10, marginHorizontal: 16, marginTop: 16 },
  summaryCard:     { flex: 1, backgroundColor: "#161616", borderRadius: 14, padding: 14, alignItems: "center", borderWidth: 1, borderColor: "#222" },
  summaryDot:      { width: 8, height: 8, borderRadius: 4, marginBottom: 6 },
  summaryNum:      { color: "#fff", fontSize: 20, fontWeight: "900" },
  summaryLbl:      { color: "#888", fontSize: 10, marginTop: 2, textAlign: "center" },
  listSection:     { paddingHorizontal: 16, marginTop: 24 },
  listTitle:       { color: "#fff", fontSize: 16, fontWeight: "800", marginBottom: 12 },
  emptyBox:        { backgroundColor: "#161616", borderRadius: 14, padding: 30, alignItems: "center", borderWidth: 1, borderColor: "#222" },
  emptyEmoji:      { fontSize: 34, marginBottom: 8 },
  emptyTxt:        { color: "#888", fontSize: 13, textAlign: "center" },
});

const rc = StyleSheet.create({
  card:        { backgroundColor: "#161616", borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: "#222" },
  topRow:      { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  avatar:      { width: 38, height: 38, borderRadius: 19, backgroundColor: "#222", alignItems: "center", justifyContent: "center" },
  name:        { color: "#fff", fontWeight: "800", fontSize: 14 },
  lga:         { color: "#888", fontSize: 12, marginTop: 1 },
  statusRow:   { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 },
  dot:         { width: 7, height: 7, borderRadius: 4 },
  statusTxt:   { fontSize: 12, fontWeight: "800", letterSpacing: 0.4 },
  subTxt:      { color: "#666", fontSize: 12, marginBottom: 10 },
  bottomRow:   { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderTopWidth: 1, borderTopColor: "#222", paddingTop: 10 },
  rewardLabel: { color: "#666", fontSize: 10, marginBottom: 2 },
  rewardAmt:   { color: "#fff", fontSize: 16, fontWeight: "900" },
  jobId:       { color: "#555", fontSize: 11 },
  ratingTxt:   { color: "#FFC107", fontSize: 12, marginTop: 8 },
});

const sh = StyleSheet.create({
  overlay:     { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  sheet:       { backgroundColor: "#161616", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, borderWidth: 1, borderColor: "#2a2a2a", borderBottomWidth: 0 },
  handle:      { width: 40, height: 4, backgroundColor: "#333", borderRadius: 2, alignSelf: "center", marginBottom: 14 },
  headerRow:   { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  title:       { color: "#fff", fontSize: 18, fontWeight: "900" },
  closeBtn:    { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  hero:        { color: "#aaa", fontSize: 13, lineHeight: 20, marginBottom: 20 },
  fieldLabel:  { color: "#666", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginBottom: 6 },
  codeBox:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#0d0d0d", borderRadius: 12, padding: 14, borderWidth: 1.5, borderColor: "#FF6B00", marginBottom: 16 },
  codeTxt:     { color: "#FF6B00", fontSize: 20, fontWeight: "900", letterSpacing: 2 },
  copyTxt:     { color: "#888", fontSize: 12, fontWeight: "700" },
  linkBox:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#0d0d0d", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "#2a2a2a", marginBottom: 20, gap: 10 },
  linkTxt:     { color: "#ccc", fontSize: 13, flex: 1 },
  waBtn:       { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#25D366", borderRadius: 14, paddingVertical: 15, marginBottom: 10 },
  waBtnTxt:    { color: "#fff", fontWeight: "900", fontSize: 15 },
  shareBtn:    { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 14, paddingVertical: 14, borderWidth: 1, borderColor: "#FF6B00", marginBottom: 14 },
  shareBtnTxt: { color: "#FF6B00", fontWeight: "800", fontSize: 14 },
  disclaimer:  { color: "#555", fontSize: 11, textAlign: "center" },
});

const wd = StyleSheet.create({
  input:     { backgroundColor: "#0d0d0d", borderRadius: 12, padding: 14, color: "#fff", fontSize: 15, marginBottom: 14, borderWidth: 1, borderColor: "#2a2a2a" },
  error:     { color: "#ef4444", fontSize: 13, marginBottom: 12, textAlign: "center" },
  submitBtn: { backgroundColor: "#FF6B00", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10 },
  submitTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
});