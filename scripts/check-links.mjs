// On some NTFS mounts a directory listing doesn't mark every symlink as a symlink. Metro trusts the listing, so it skips
// those packages and reports "Unable to resolve module". This finds such links and recreates them.
// The repair lasts only until the drive's cache is cleared; apps/mobile/metro.config.js copes without it.
// node scripts/check-links.mjs --fix
import { lstatSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url)), fix = process.argv.includes("--fix"); let seen = 0;
const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const wrong = (dir) => list(dir).flatMap((e) => {
  const p = join(dir, e.name), real = lstatSync(p).isSymbolicLink();
  if (real) { seen++; return e.isSymbolicLink() ? [] : [p]; }
  return e.isDirectory() && e.name.startsWith("@") ? wrong(p) : [];
});
const store = join(root, "node_modules/.pnpm");
const places = [...list(store).map((d) => join(store, d.name, "node_modules")), ...["", "apps/web", "apps/mobile", "tests/e2e", ...list(join(root, "packages")).map((x) => `packages/${x.name}`)].map((d) => join(root, d, "node_modules"))];
let bad = places.flatMap(wrong); const total = seen;
for (const p of bad) console.log(relative(root, p));
if (fix && bad.length) { for (const p of bad) { const to = readlinkSync(p); unlinkSync(p); symlinkSync(to, p); } bad = places.flatMap(wrong); }
console.log(`${total} links checked, ${bad.length} mislabelled${fix ? " after fixing" : ""}`); process.exitCode = bad.length ? 1 : 0;
