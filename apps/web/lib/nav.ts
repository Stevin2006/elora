import { BookHeart, House, MessageCircle, Network, Settings, type LucideIcon } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";

export type Sub = readonly [label: string, href: string];
/** April has no icon here because she has her own mark. `also` lists pages that belong here without being a section. */
export type Place = { href: string; label: string; icon?: LucideIcon; subs?: readonly Sub[]; also?: readonly string[] };
/** Elora has five places. Everything else lives inside one of them, so nobody has to learn a menu. */
export const PLACES: Place[] = [
  { href: "/", label: "Home", icon: House, also: ["/posts"] },
  { href: "/messages", label: "Chats", icon: MessageCircle, subs: [["Chats", "/messages"], ["Calls", "/calls"]], also: ["/rehearse"] },
  { href: "/april", label: "April", subs: [["Ask", "/april"], ["Remembered", "/memories"], ["Reminders", "/april/reminders"]], also: ["/reconnect"] },
  { href: "/tree", label: "Family", icon: Network, subs: [["Tree", "/tree"], ["People", "/tree?view=members"], ["Friends", "/friends"], ["Calendar", "/events"], ["Families", "/families"], ["Invitations", "/families?view=invitations"], ["Find a relation", "/tree/discover"]], also: ["/people"] },
  { href: "/heritage", label: "Memories", icon: BookHeart, subs: [["Stories", "/heritage"], ["Timeline", "/heritage?view=timeline"], ["Echo", "/echo"], ["Saved", "/saved"]] },
];
export const SETTINGS: Place = { href: "/settings", label: "Settings", icon: Settings, subs: [["Account", "/settings"], ["Privacy", "/settings?view=privacy"], ["Security", "/settings?view=security"], ["Consent", "/settings?view=consent"], ["Language", "/settings?view=language"], ["Notifications", "/settings?view=notifications"]] };
/** Smaller choices inside one section, also kept in the address as ?view=. */
const VIEWS: Record<string, readonly Sub[]> = {
  "/calls": [["Recent", "/calls"], ["Missed", "/calls?view=missed"], ["Audio", "/calls?view=audio"], ["Video", "/calls?view=video"]],
  "/events": [["Upcoming", "/events"], ["Month", "/events?view=calendar"], ["Past", "/events?view=past"]],
  "/echo": [["My recordings", "/echo"], ["Who may use my voice", "/echo?view=profiles"], ["Permissions", "/echo?view=consent"]],
};

const within = (path: string, base: string) => path === base || (base !== "/" && path.startsWith(base + "/"));
/** The place a page belongs to: the longest match wins, so /april/reminders isn't filed elsewhere. */
export function placeOf(path: string): Place | undefined {
  let best: Place | undefined, size = -1;
  for (const p of [...PLACES, SETTINGS]) for (const base of [p.href, ...(p.also ?? []), ...(p.subs ?? []).map((s) => s[1].split("?")[0]!)]) if (within(path, base) && base.length > size) { best = p; size = base.length; }
  return best;
}
/** Which section is open, kept in the address so it can be linked to and survives going back. */
export function useView(): string { return useSearchParams().get("view") ?? ""; }
const open = (list: readonly Sub[], path: string, view: string) => { const here = list.filter((s) => s[1].split("?")[0] === path); return (here.find((s) => (s[1].split("view=")[1] ?? "") === view) ?? here[0])?.[1]; };
export function useSubs() {
  const path = usePathname(), view = useView(), subs = placeOf(path)?.subs ?? [], views = VIEWS[path] ?? [];
  return { subs, now: open(subs, path, view), views, viewNow: open(views, path, view) };
}
/** Sections of Family, and one family, fill the screen as the tree does. A relative's own page is for reading and stays narrow. */
export function useWide(): boolean { const path = usePathname(); return placeOf(path)?.href === "/tree" && !within(path, "/people"); }
