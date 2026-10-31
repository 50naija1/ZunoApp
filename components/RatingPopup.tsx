import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Animated,
    Image,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";

export type RatingItem = {
  request_id: number;
  job_id: number;
  job_title: string;
  other_name: string;
  other_photo: string | null;
  show_now?: boolean;
};

type Props = {
  visible: boolean;
  item: RatingItem | null;
  raterRole: "customer" | "artisan"; // who is rating
  submitting: boolean;
  success: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (rating: number, comment: string) => void;
};

const C = {
  bg: "#090B10", surface: "#11141B", surface2: "#171B24",
  line: "rgba(255,255,255,0.08)", text: "#F5F7FA", soft: "#A0A8B7", dim: "#667085",
  orange: "#FF6B00", orangeBg: "rgba(255,107,0,0.14)", orangeLine: "rgba(255,107,0,0.45)",
  gold: "#FFB800", green: "#22C55E", greenBg: "rgba(34,197,94,0.14)", red: "#EF4444",
};
const LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export default function RatingPopup({
  visible, item, raterRole, submitting, success, error, onClose, onSubmit,
}: Props) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const scale = useRef(new Animated.Value(0.92)).current;

  useEffect(() => { setRating(0); setComment(""); }, [item?.request_id]);
  useEffect(() => {
    if (visible) {
      scale.setValue(0.92);
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 120, friction: 9 }).start();
    }
  }, [visible, item?.request_id]);

  if (!item) return null;
  const isCustomer = raterRole === "customer";
  const title = isCustomer ? "How was your service?" : "How was your customer?";
  const sub = isCustomer ? "Rate your artisan" : "Rate your customer";

  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={st.overlay}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <Animated.View style={[st.card, { transform: [{ scale }] }]}>
            {/* X close icon, top-right */}
            <TouchableOpacity
              style={st.closeBtn}
              onPress={onClose}
              disabled={submitting}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
              activeOpacity={0.7}>
              <Ionicons name="close" size={20} color={C.soft} />
            </TouchableOpacity>

            {success ? (
              <View style={st.successWrap}>
                <View style={st.successIcon}>
                  <Ionicons name="checkmark" size={38} color={C.green} />
                </View>
                <Text style={st.title}>Thank you!</Text>
                <Text style={st.sub}>Your rating has been sent.</Text>
              </View>
            ) : (
              <>
                <View style={st.avatarRing}>
                  {item.other_photo ? (
                    <Image source={{ uri: item.other_photo }} style={st.avatarImg} />
                  ) : (
                    <Ionicons name="person" size={34} color="#fff" />
                  )}
                </View>
                <Text style={st.title}>{title}</Text>
                <Text style={st.sub}>{sub}</Text>
                <Text style={st.name} numberOfLines={1}>{item.other_name}</Text>
                <View style={st.jobPill}>
                  <Ionicons name="briefcase-outline" size={13} color={C.orange} />
                  <Text style={st.jobTxt} numberOfLines={1}>{item.job_title}</Text>
                </View>

                <View style={st.starsRow}>
                  {[1, 2, 3, 4, 5].map(n => (
                    <TouchableOpacity
                      key={n}
                      onPress={() => setRating(n)}
                      disabled={submitting}
                      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                      accessibilityRole="button"
                      accessibilityLabel={`${n} ${n === 1 ? "star" : "stars"}`}
                      activeOpacity={0.7}>
                      <Ionicons name={n <= rating ? "star" : "star-outline"} size={40} color={n <= rating ? C.gold : C.dim} />
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={[st.ratingLabel, rating === 0 && { color: C.dim }]}>
                  {rating === 0 ? "Tap a star to rate" : LABELS[rating]}
                </Text>

                <TextInput
                  style={st.input}
                  placeholder="Write a review (optional)"
                  placeholderTextColor={C.dim}
                  multiline
                  maxLength={500}
                  value={comment}
                  onChangeText={setComment}
                  editable={!submitting}
                />

                {!!error && <Text style={st.error}>{error}</Text>}

                <TouchableOpacity
                  style={[st.submitBtn, (rating === 0 || submitting) && st.submitOff]}
                  onPress={() => onSubmit(rating, comment.trim())}
                  disabled={rating === 0 || submitting}
                  activeOpacity={0.85}>
                  {submitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={st.submitTxt}>{error ? "Try Again" : "Submit Rating"}</Text>
                  )}
                </TouchableOpacity>
                <Text style={st.later}>You can close this and rate later.</Text>
              </>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: { flexGrow: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "center", alignItems: "center", padding: 20 },
  card: { width: "100%", backgroundColor: C.surface, borderRadius: 24, borderWidth: 1.5, borderColor: C.orangeLine, paddingHorizontal: 22, paddingTop: 30, paddingBottom: 22, alignItems: "center" },
  closeBtn: { position: "absolute", top: 12, right: 12, width: 36, height: 36, borderRadius: 18, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center", zIndex: 5 },
  avatarRing: { width: 84, height: 84, borderRadius: 42, borderWidth: 2.5, borderColor: C.orange, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", overflow: "hidden", marginBottom: 14 },
  avatarImg: { width: "100%", height: "100%" },
  title: { color: C.text, fontSize: 20, fontWeight: "900", textAlign: "center" },
  sub: { color: C.soft, fontSize: 13, marginTop: 3, textAlign: "center" },
  name: { color: C.orange, fontSize: 17, fontWeight: "800", marginTop: 8, maxWidth: "90%" },
  jobPill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.orangeBg, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginTop: 8, maxWidth: "90%" },
  jobTxt: { color: C.orange, fontSize: 12, fontWeight: "700", flexShrink: 1 },
  starsRow: { flexDirection: "row", gap: 8, marginTop: 22 },
  ratingLabel: { color: C.gold, fontSize: 14, fontWeight: "800", marginTop: 8, height: 20 },
  input: { width: "100%", minHeight: 84, backgroundColor: C.surface2, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 14, color: C.text, fontSize: 14, textAlignVertical: "top", marginTop: 16 },
  error: { color: C.red, fontSize: 13, textAlign: "center", marginTop: 12 },
  submitBtn: { width: "100%", backgroundColor: C.orange, borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 16 },
  submitOff: { opacity: 0.45 },
  submitTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
  later: { color: C.dim, fontSize: 12, marginTop: 12 },
  successWrap: { alignItems: "center", paddingVertical: 24 },
  successIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: C.greenBg, alignItems: "center", justifyContent: "center", marginBottom: 14 },
});