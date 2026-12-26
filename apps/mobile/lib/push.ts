import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { api, ok } from "./data";

/** The screen that is open, so a message in the chat being read makes no sound. */
let open = "";
export const nowOpen = (path: string) => { open = path; };
// While the app is open, a call takes over the screen and other news is shown by the live connection.
Notifications.setNotificationHandler({ handleNotification: async (n) => {
  const d = n.request.content.data, show = d?.kind === "message" && d.link !== open;
  return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
} });

const save = (token: unknown) => ok(api.POST("/api/v1/users/me/devices", { body: { platform: "android", push_token: String(token) } }));
/** Asks once, after sign-in. An app built without Firebase settings (docs/DEPLOYMENT.md) skips it, and is only reached while open. */
export async function registerPush() {
  if (!Device.isDevice || !(Constants.expoConfig?.extra as { push?: boolean } | undefined)?.push) return;
  const { AndroidImportance: How, AndroidNotificationVisibility: Seen, setNotificationChannelAsync: channel } = Notifications;
  // Android never lets an app make an existing channel louder, so messages have one of their own.
  await channel("calls", { name: "Calls", importance: How.MAX, vibrationPattern: [0, 700, 500, 700, 500, 700], lockscreenVisibility: Seen.PUBLIC, bypassDnd: false });
  await channel("messages", { name: "Messages", importance: How.HIGH, lockscreenVisibility: Seen.PRIVATE });
  await channel("default", { name: "Reminders and family news", importance: How.DEFAULT, lockscreenVisibility: Seen.PRIVATE });
  if (!(await Notifications.requestPermissionsAsync()).granted) return;
  await save((await Notifications.getDevicePushTokenAsync()).data);
}
export function onPushTap(show: (link: string) => void) {
  const go = (r: Notifications.NotificationResponse | null) => { const link = r?.notification.request.content.data?.link; if (typeof link === "string" && link.startsWith("/")) show(link); };
  void Notifications.getLastNotificationResponseAsync().then(go);
  const tap = Notifications.addNotificationResponseReceivedListener(go), moved = Notifications.addPushTokenListener((t) => void save(t.data).catch(() => null)); // Google changes the address now and then
  return () => { tap.remove(); moved.remove(); };
}
