import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export function readLiveKeyFile(path, approvedIdentity = undefined) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.uid !== process.getuid?.() || (file.mode & 0o077) || file.size > 16384) {
      throw new Error("invalid_live_key_file");
    }
    const identity = [file.dev, file.ino, file.size, file.mtimeMs, file.ctimeMs].join(":");
    if (approvedIdentity !== undefined && identity !== approvedIdentity) throw new Error("live_key_file_changed");
    const key = parseEnv(readFileSync(fd, "utf8")).TYPESAFE_API_KEY;
    if (!key || !/^[!-~]{1,512}$/.test(key)) throw new Error("invalid_live_key_file");
    return { key, identity };
  } finally {
    closeSync(fd);
  }
}
