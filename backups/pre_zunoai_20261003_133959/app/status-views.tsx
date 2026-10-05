import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import StatusViewsScreen from "../screens/statusViews";
import { useStatusToken } from "../services/useStatusToken";

export default function StatusViewsRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token, ready } = useStatusToken();
  if (!ready) return <View style={{ flex: 1, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" }}><ActivityIndicator color="#f97316" /></View>;
  return <StatusViewsScreen token={token} statusId={Number(id)} onClose={() => router.back()} />;
}