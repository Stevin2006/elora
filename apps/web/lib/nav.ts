import { Bookmark, BookOpen, CalendarDays, Compass, Drama, HeartHandshake, Home, MessageCircle, Mic, Network, Phone, Settings, UsersRound, type LucideIcon } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";

export type Sub = readonly [label: string, href: string];
/** April has no icon here because she has her own mark. */
export type Place = { href: string; label: string; hint: string; icon?: LucideIcon; subs?: readonly Sub[]; under?: "april" };
/** Every place in Elora, in one list, so the sidebar and the row of sub-sections on each page can't disagree. */
export const SECTIONS: { title: string; places: Place[] }[] = [
  { title: "Discover", places: [
    { href: "/", label: "Home", hint: "What your family is sharing", icon: Home },
    { href: "/families", label: "Family networks", hint: "Create, join and manage families", icon: UsersRound, subs: [["My families", "/families"], ["Invitations", "/families?view=invitations"], ["Create family", "/families?view=new"]] },
    { href: "/tree", label: "Family tree", hint: "See how everyone is related", icon: Network, subs: [["Tree view", "/tree"], ["Members", "/tree?view=members"], ["Discover relations", "/tree/discover"]] },
    { href: "/search", label: "Explore", hint: "Search people, posts and memories", icon: Compass },
  ] },
  { title: "Communication", places: [
    { href: "/messages", label: "Messages", hint: "Private and family chats", icon: MessageCircle },
    { href: "/calls", label: "Calls", hint: "Voice calls, video calls and call history", icon: Phone, subs: [["Recent", "/calls"], ["Missed", "/calls?view=missed"], ["Audio", "/calls?view=audio"], ["Video", "/calls?view=video"]] },
  ] },
  { title: "April intelligence", places: [
    { href: "/april", label: "April", hint: "Ask by text or voice", subs: [["Text chat", "/april"], ["Voice chat", "/april/voice"], ["Memories", "/memories"], ["Reminders", "/april/reminders"]] },
    { href: "/echo/practice", label: "Simulations", hint: "Rehearse a conversation first", icon: Drama, under: "april", subs: [["New simulation", "/echo/practice"], ["Text", "/echo/practice?view=text"], ["Voice", "/echo/practice?view=voice"], ["History", "/echo/practice?view=history"]] },
    { href: "/reconnect", label: "Reconnect", hint: "Work through a misunderstanding", icon: HeartHandshake, under: "april", subs: [["Guidance", "/reconnect"], ["Rehearsal", "/reconnect?view=rehearsal"], ["Mediation", "/reconnect?view=mediation"]] },
  ] },
  { title: "Family memories", places: [
    { href: "/heritage", label: "Heritage", hint: "Stories and family knowledge", icon: BookOpen, subs: [["Stories", "/heritage"], ["Record a story", "/heritage/new"], ["Timeline", "/heritage?view=timeline"]] },
    { href: "/echo", label: "Echo", hint: "Keep your voice, and decide who may use it", icon: Mic, subs: [["Voice archive", "/echo"], ["Voice profiles", "/echo?view=profiles"], ["Consent", "/echo?view=consent"]] },
    { href: "/events", label: "Events", hint: "Birthdays, anniversaries and gatherings", icon: CalendarDays, subs: [["Upcoming", "/events"], ["Calendar", "/events?view=calendar"], ["Create event", "/events?view=new"], ["Past", "/events?view=past"]] },
    { href: "/saved", label: "Saved", hint: "Posts and stories you kept", icon: Bookmark },
  ] },
];
export const SETTINGS: Place = { href: "/settings", label: "Settings", hint: "Account, privacy and consent", icon: Settings, subs: [["Account", "/settings"], ["Privacy", "/settings?view=privacy"], ["Security", "/settings?view=security"], ["Consent", "/settings?view=consent"], ["Language", "/settings?view=language"], ["Notifications", "/settings?view=notifications"]] };
export const PLACES = [...SECTIONS.flatMap((s) => s.places), SETTINGS];

const within = (path: string, base: string) => path === base || (base !== "/" && path.startsWith(base + "/"));
/** The place a page belongs to: the longest match wins, so a simulation isn't filed under Echo. */
export function placeOf(path: string): Place | undefined {
  let best: Place | undefined, size = -1;
  for (const p of PLACES) for (const base of [p.href, ...(p.subs ?? []).map((s) => s[1].split("?")[0]!)]) if (within(path, base) && base.length > size) { best = p; size = base.length; }
  return best;
}
/** Which sub-section is open, kept in the address so it can be linked to and survives going back. */
export function useView(): string { return useSearchParams().get("view") ?? ""; }
export function useSubs() {
  const path = usePathname(), view = useView(), subs = placeOf(path)?.subs ?? [], here = subs.filter((s) => s[1].split("?")[0] === path);
  return { subs, now: (here.find((s) => (s[1].split("view=")[1] ?? "") === view) ?? here[0])?.[1] };
}
