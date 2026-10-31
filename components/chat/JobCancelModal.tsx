import { useState } from "react";
import { ActivityIndicator, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";

type Props = {
  reasons: string[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string, note: string) => void;
};

export function JobCancelModal({ reasons, busy, onClose, onConfirm }: Props) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const isOther = reason === "Other";
  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.8)" }}>
        <View style={{ backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 40, maxHeight: "90%" }}>
          <Text style={{ color: "#fff", fontSize: 20, fontWeight: "900", marginBottom: 6 }}>Cancel This Job?</Text>
          <Text style={{ color: "#888", fontSize: 13, lineHeight: 20, marginBottom: 16 }}>Please select a reason for cancelling this job.</Text>
          <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
            {reasons.map(r => {
              const on = reason === r;
              return (
                <TouchableOpacity key={r} onPress={() => setReason(r)} activeOpacity={0.8}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: on ? "#1e0d00" : "#161616", borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: on ? "#f97316" : "#232323" }}>
                  <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? "#f97316" : "#333", alignItems: "center", justifyContent: "center" }}>
                    {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#f97316" }} />}
                  </View>
                  <Text style={{ color: on ? "#fff" : "#888", fontSize: 14, flex: 1 }}>{r}</Text>
                </TouchableOpacity>
              );
            })}
            {isOther && (
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Add details (optional)"
                placeholderTextColor="#555"
                maxLength={255}
                multiline
                style={{ backgroundColor: "#1a1a1a", borderRadius: 12, padding: 14, color: "#fff", fontSize: 14, borderWidth: 1, borderColor: "#252525", minHeight: 70, textAlignVertical: "top", marginTop: 4 }}
              />
            )}
          </ScrollView>
          <TouchableOpacity disabled={!reason || busy} onPress={() => onConfirm(reason, isOther ? note : "")} activeOpacity={0.85}
            style={{ backgroundColor: reason ? "#ef4444" : "#2a2a2a", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 14 }}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontWeight: "800", fontSize: 15 }}>Confirm Cancellation</Text>}
          </TouchableOpacity>
          <TouchableOpacity disabled={busy} onPress={onClose} style={{ paddingVertical: 14, alignItems: "center" }}>
            <Text style={{ color: "#888", fontSize: 14 }}>Keep Job</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}