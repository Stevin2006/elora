import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { api, ok } from "./data";

// While the app is open, the live connection already shows messages and calls.
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }) });

/** Asks once, after sign-in. Needs a Firebase project (docs/DEPLOYMENT.md); without one this quietly does nothing. */
export async function registerPush() {
  await Notifications.setNotificationChannelAsync("calls", { name: "Calls", importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 700, 500, 700, 500, 700], lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC, bypassDnd: false });
  await Notifications.setNotificationChannelAsync("default", { name: "Messages and reminders", importance: Notifications.AndroidImportance.DEFAULT, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE });
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!Device.isDevice || !projectId) return;
  if (!(await Notifications.requestPermissionsAsync()).granted) return;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await ok(api.POST("/api/v1/users/me/devices", { body: { platform: "android", push_token: data } }));
}
export function onPushTap(open: (link: string) => void) {
  const go = (r: Notifications.NotificationResponse | null) => { const link = r?.notification.request.content.data?.link; if (typeof link === "string" && link.startsWith("/")) open(link); };
  void Notifications.getLastNotificationResponseAsync().then(go);
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}
