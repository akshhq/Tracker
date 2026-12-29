import { readFileSync, readdirSync, lstatSync } from "node:fs";
const files = readdirSync("dist", { recursive: true }).map((s) =>
  s.replaceAll("\\", "/"),
);
for (const f of files) {
  const path = "dist/" + f;
  if (lstatSync(path).isSymbolicLink()) throw Error("Link in output");
  if (f === "assets" || f === "ambitious") continue;
  if (
    !/^(index\.html|planner-credits\.txt|ambitious\/index\.html|manifest\.webmanifest|hills\.svg|sw\.js|icon-(192|512)\.png|assets\/[\w.-]+\.(js|css|woff2|svg|webp|jpg))$/.test(
      f,
    )
  )
    throw Error("Unexpected artifact " + f);
  if (/\.(woff2|png|webp|jpg)$/.test(f)) continue;
  const text = readFileSync(path, "utf8");
  if (
    /PRIVATE KEY|SYNC_HASH|GOOGLE_SECRET|VAPID_PRIVATE|\.csv\b|\.sqlite|example@gmail|INITIAL_PROFILE|OWNER_SUB|BEGIN OPENSSH|127\.0\.0\.1:8787|gh[pousr]_[a-zA-Z0-9]{32}|[A-Za-z]:\\\\Users\\\\|LOCAL_SYNC_TOKEN|Review graph algorithms/.test(
      text,
    )
  )
    throw Error("Private marker in " + f);
}
console.log("Static allowlist passed");
