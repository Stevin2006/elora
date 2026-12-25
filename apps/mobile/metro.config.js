const fs = require("node:fs");
const { join } = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

// On NTFS, Linux can list a link to a package as an ordinary file. Metro believes the listing and then can't find the
// package. scripts/check-links.mjs repairs the links, but they go wrong again as soon as the drive's cache is cleared,
// for example during a long build. So here a "file" in a folder that holds package links is checked against the drive
// before it's believed. Only on NTFS.
const NTFS = [0x7366746e, 0x5346544e]; // the kernel's ntfs3 driver, and the older ntfs one
const HOLDS_LINKS = /[\\/]node_modules([\\/]@[^\\/]+)?[\\/]?$/;
if (process.platform === "linux" && NTFS.includes(fs.statfsSync(__dirname).type)) {
  const entry = fs.Dirent.prototype, { isFile, isSymbolicLink } = entry;
  entry.isSymbolicLink = function () {
    if (isSymbolicLink.call(this)) return true;
    const dir = String(this.parentPath);
    return isFile.call(this) && HOLDS_LINKS.test(dir) && !!fs.lstatSync(join(dir, String(this.name)), { throwIfNoEntry: false })?.isSymbolicLink();
  };
  entry.isFile = function () { return isFile.call(this) && !this.isSymbolicLink(); };
}

module.exports = getDefaultConfig(__dirname);
