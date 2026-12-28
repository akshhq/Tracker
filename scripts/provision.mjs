// Offline key generation only. Call explicitly during approved setup.
import { generateKeyPairSync, createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const folder = join(homedir(), ".tracker-profile");
mkdirSync(folder, { mode: 0o700, recursive: true });
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const { x, y, d } = privateKey.export({ format: "jwk" });
const pub = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(x, "base64url"),
  Buffer.from(y, "base64url"),
]);
const sync = randomBytes(32).toString("base64url");
for (const [name, value] of Object.entries({
  VAPID_PRIVATE: d,
  VAPID_PUBLIC: pub.toString("base64url"),
  TRACKER_TOKEN: sync,
  SYNC_HASH: createHash("sha256").update(sync).digest("hex"),
})) {
  writeFileSync(join(folder, name), value, { flag: "wx", mode: 0o600 });
}
console.log(
  "Generated four files in the private profile. Keep them outside Git.",
);
