/** Checks shared by web and Android, for quick feedback. The API repeats every one of them and has the final say. */
export function identifierProblem(v: string): string | null {
  const s = v.trim();
  if (!s) return "Enter your email or phone number";
  if (s.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? null : "That email doesn't look complete";
  const p = s.replace(/[\s\-()]/g, "");
  return /^([6-9]\d{9}|\+[1-9]\d{7,14})$/.test(p) ? null : "Use a 10-digit Indian mobile number, or start with + and the country code";
}
export const tidyUsername = (v: string): string => v.trim().replace(/^@/, "").toLowerCase();
export function usernameProblem(v: string): string | null {
  const s = tidyUsername(v);
  if (s.length < 3 || s.length > 30) return "Use 3 to 30 characters";
  if (!/^[a-z]/.test(s)) return "Start with an English letter";
  return /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/.test(s) ? null : "Use only English letters, numbers, dots and underscores";
}
export const passwordProblem = (v: string): string | null =>
  v.length < 10 ? "Use at least 10 characters" : v.length > 128 ? "Use at most 128 characters" : null;

export function birthDateProblem(iso: string, today = new Date()): string | null {
  const d = new Date(iso + "T00:00:00");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(d.getTime())) return "Enter your date of birth";
  if (d > today || d.getFullYear() < today.getFullYear() - 125) return "Check the year";
  const adultAt = new Date(d.getFullYear() + 13, d.getMonth(), d.getDate());
  return adultAt > today ? "You need to be 13 or older to have an account" : null;
}

export const MB = 1024 * 1024;
const LIMITS: Record<string, number> = { image: 15, video: 200, audio: 60, "application/pdf": 25 };
const TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime", "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/wav", "application/pdf"];
export function fileProblem(type: string, size: number): string | null {
  const t = type.split(";")[0]!.toLowerCase();
  if (!TYPES.includes(t)) return "That kind of file can't be shared here. Try a photo, video, audio file or PDF.";
  const max = LIMITS[t] ?? LIMITS[t.split("/")[0]!]!;
  return size > max * MB ? `That file is too large. The limit is ${max} MB.` : null;
}
