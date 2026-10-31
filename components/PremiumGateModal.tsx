import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useRef } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { durationText, formatNaira, periodShort, PremiumPlan } from "../services/premiumPlan";

type Props = {
  visible: boolean;
  reason: "required" | "expired";
  plan: PremiumPlan | null;
  loadingPlan: boolean;
  onRetryPlan: () => void;
  onViewPlans: () => void;
  onChatAdmin: () => void;
  onClose: () => void;
};

const K = {
  surface: "#11141B",
  surface2: "#171B24",
  line: "rgba(255,255,255,0.10)",
  text: "#F5F7FA",
  soft: "#A0A8B7",
  dim: "#667085",
  orange: "#FF6B00",
  orangeBg: "rgba(255,107,0,0.14)",
  gold: "#FFB800",
  goldBg: "rgba(255,184,0,0.12)",
  red: "#EF4444",
  redBg: "rgba(239,68,68,0.12)",
};

export default function PremiumGateModal({
  visible, reason, plan, loadingPlan, onRetryPlan, onViewPlans, onChatAdmin, onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const expired = reason === "expired";

  // Blocks repeated taps: a second tap within 800ms is ignored.
  const lock = useRef(false);
  const once = (fn: () => void) => () => {
    if (lock.current) return;
    lock.current = true;
    fn();
    setTimeout(() => { lock.current = false; }, 800);
  };

  const title = expired ? "Premium Subscription Expired" : "Premium Subscription Required";
  const message = expired
    ? "Your account is currently on the Basic plan. You can still receive job requests, but you must renew Premium to accept them."
    : "You can receive and view job requests on the Basic plan. To accept jobs and get hired through Zuno.ng, you need an active Premium subscription.";

  return (
    <Modal transparent animationType="fade" visible={visible} statusBarTranslucent onRequestClose={onClose}>
      <View
        style={[
          s.overlay,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 },
        ]}>
        <View style={[s.card, { borderColor: expired ? K.red : K.orange }]}>
          <TouchableOpacity
            style={s.closeBtn}
            onPress={once(onClose)}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={20} color={K.soft} />
          </TouchableOpacity>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={s.body}>
            <View style={[s.iconWrap, { backgroundColor: expired ? K.redBg : K.goldBg }]}>
              <MaterialCommunityIcons name="crown" size={32} color={expired ? K.red : K.gold} />
            </View>

            <Text style={s.title} accessibilityRole="header">{title}</Text>
            <Text style={s.message}>{message}</Text>

            {/* Price box: always from the server, never typed in */}
            <View style={s.priceBox}>
              {plan ? (
                <>
                  <View style={s.priceRow}>
                    <Text style={s.price}>{formatNaira(plan.price)}</Text>
                    <Text style={s.period}> {periodShort(plan.duration_days)}</Text>
                  </View>
                  <Text style={s.billing}>
                    Premium costs {formatNaira(plan.price)} for {durationText(plan.duration_days)}. Your
                    subscription must be active to accept new jobs. Review the available plan details
                    before subscribing.
                  </Text>
                </>
              ) : loadingPlan ? (
                <View style={s.priceLoading}>
                  <ActivityIndicator color={K.orange} />
                  <Text style={s.billing}>Loading price...</Text>
                </View>
              ) : (
                <View style={s.priceLoading}>
                  <Text style={s.billing}>We could not load the Premium price right now.</Text>
                  <TouchableOpacity
                    onPress={once(onRetryPlan)}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading price">
                    <Text style={s.retry}>Tap to retry</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            <TouchableOpacity
              style={s.primaryBtn}
              onPress={once(onViewPlans)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="View Premium Plans">
              <MaterialCommunityIcons name="crown" size={18} color="#fff" />
              <Text style={s.primaryTxt}>  View Premium Plans</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={s.secondaryBtn}
              onPress={once(onChatAdmin)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Chat with Admin">
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={K.text} />
              <Text style={s.secondaryTxt}>  Chat with Admin</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={s.laterBtn}
              onPress={once(onClose)}
              accessibilityRole="button"
              accessibilityLabel="Maybe later">
              <Text style={s.laterTxt}>Maybe Later</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.82)", justifyContent: "center", paddingHorizontal: 20 },
  card:         { backgroundColor: K.surface, borderRadius: 22, borderWidth: 1.5, maxHeight: "100%", overflow: "hidden" },
  closeBtn:     { position: "absolute", top: 14, right: 14, zIndex: 5, width: 32, height: 32, borderRadius: 16, backgroundColor: K.surface2, alignItems: "center", justifyContent: "center" },
  body:         { padding: 24, paddingTop: 28, alignItems: "center" },
  iconWrap:     { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title:        { color: K.text, fontSize: 20, fontWeight: "800", textAlign: "center", marginBottom: 10, paddingHorizontal: 18 },
  message:      { color: K.soft, fontSize: 14, lineHeight: 21, textAlign: "center", marginBottom: 18 },
  priceBox:     { width: "100%", backgroundColor: K.surface2, borderRadius: 16, borderWidth: 1, borderColor: K.line, padding: 16, marginBottom: 20 },
  priceRow:     { flexDirection: "row", alignItems: "baseline", justifyContent: "center", marginBottom: 8 },
  price:        { color: K.orange, fontSize: 30, fontWeight: "900" },
  period:       { color: K.soft, fontSize: 14, fontWeight: "600" },
  billing:      { color: K.soft, fontSize: 12.5, lineHeight: 19, textAlign: "center" },
  priceLoading: { alignItems: "center", gap: 8, paddingVertical: 4 },
  retry:        { color: K.orange, fontSize: 14, fontWeight: "800" },
  primaryBtn:   { width: "100%", flexDirection: "row", backgroundColor: K.orange, borderRadius: 14, paddingVertical: 16, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  primaryTxt:   { color: "#fff", fontSize: 16, fontWeight: "800" },
  secondaryBtn: { width: "100%", flexDirection: "row", backgroundColor: "rgba(255,255,255,0.05)", borderRadius: 14, paddingVertical: 15, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: K.line, marginBottom: 6 },
  secondaryTxt: { color: K.text, fontSize: 15, fontWeight: "700" },
  laterBtn:     { paddingVertical: 12, paddingHorizontal: 20 },
  laterTxt:     { color: K.dim, fontSize: 14 },
});