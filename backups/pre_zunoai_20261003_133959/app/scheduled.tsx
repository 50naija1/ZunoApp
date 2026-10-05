import { useRouter } from "expo-router";
import ScheduledJobsScreen from "../screens/scheduled";

export default function ScheduledRoute() {
  const router = useRouter();

  return (
    <ScheduledJobsScreen
      onClose={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/dashboard");
      }}
      onScheduleNew={() => {
        router.push("/post");
      }}
    />
  );
}