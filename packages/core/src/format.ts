const DAY = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysApart = (a: Date, b: Date) => Math.round((midnight(a) - midnight(b)) / DAY);

export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** "just now", "12 min", "3 h", "Yesterday", "Tue", "14 Mar" */
export function ago(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const min = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  const days = daysApart(now, d);
  if (days === 0) return `${Math.floor(min / 60)} h`;
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-IN", { weekday: "short" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}
/** `ago` in the reader's language. Falls back to the short English form where the device can't do it. */
export function when(iso: string, lang = "en-IN", now = new Date()): string {
  if (lang === "en-IN" || typeof Intl.RelativeTimeFormat !== "function") return ago(iso, now);
  const min = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000), days = daysApart(now, new Date(iso)), say = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "narrow" });
  if (min < 60) return say.format(-Math.max(min, 0), "minute");
  if (days < 7) return days ? say.format(-days, "day") : say.format(-Math.floor(min / 60), "hour");
  return new Date(iso).toLocaleDateString(lang, { day: "numeric", month: "short" });
}
/** The same moment inside a sentence: "talked 12 h ago", "talked on 13 Dec". */
export function since(iso: string, now = new Date()): string {
  const a = ago(iso, now);
  return a === "just now" ? a : / (min|h)$/.test(a) ? `${a} ago` : a === "Yesterday" ? "yesterday" : `on ${a}`;
}
export function dayLabel(iso: string, now = new Date()): string {
  const n = daysApart(now, new Date(iso));
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  return new Date(iso).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
}
export function until(iso: string, now = new Date()): string {
  const n = daysApart(new Date(iso), now);
  return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
}
export const fullDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
export const duration = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(x).padStart(2, "0")}`;
};
export const initials = (name: string) => {
  // Keeps vowel signs with their letter: "கீ" is one letter to a reader but two code points.
  const first = (w: string) => /^\P{M}\p{M}*/u.exec(w)?.[0] ?? "";
  const w = name.trim().split(/\s+/);
  return (first(w[0] ?? "") + (w.length > 1 ? first(w.at(-1)!) : "")).toUpperCase();
};
export const sentence = (code: string) => { const s = code.replaceAll("_", " ").toLowerCase(); return s[0]!.toUpperCase() + s.slice(1); };
export const LANGUAGES = [["en-IN", "English"], ["ta-IN", "தமிழ்"], ["ml-IN", "മലയാളം"], ["hi-IN", "हिन्दी"]] as const;
/** What April can speak and chats can be translated into. Menus exist only in the four above. */
export const SPOKEN_LANGUAGES = [["en-IN", "English"], ["hi-IN", "हिन्दी"], ["ta-IN", "தமிழ்"], ["te-IN", "తెలుగు"], ["kn-IN", "ಕನ್ನಡ"], ["ml-IN", "മലയാളം"], ["mr-IN", "मराठी"], ["gu-IN", "ગુજરાતી"], ["bn-IN", "বাংলা"], ["pa-IN", "ਪੰਜਾਬੀ"], ["od-IN", "ଓଡ଼ିଆ"]] as const;
/** A language's own name. Someone may also write in one nobody can choose here, such as Urdu. */
export const languageName = (code: string) => SPOKEN_LANGUAGES.find(([c]) => c === code)?.[1] ?? new Intl.DisplayNames(["en"], { type: "language" }).of(code.split("-")[0]!) ?? code;
