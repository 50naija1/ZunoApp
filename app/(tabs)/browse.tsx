import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import BrowseAllSheet from "../BrowseAllSheet";

export default function BrowseScreen() {
  const [visible, setVisible] = useState(false);

  // Every time this tab is focused, open the sheet
  useFocusEffect(
    useCallback(() => {
      setVisible(true);
    }, [])
  );

  return (
    <View style={s.root}>
      <BrowseAllSheet visible={visible} onClose={() => setVisible(false)} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#080808" },
});