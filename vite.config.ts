import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
export default defineConfig(({ mode, command, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), "PUBLIC_");
  const build = command === "build" || isPreview;
  const url = new URL(
    build
      ? env.PUBLIC_SITE_URL || "https://example.invalid/test-path/"
      : "http://127.0.0.1:5173/",
  );
  const api = build
    ? env.PUBLIC_API_ORIGIN || "https://api.example.invalid"
    : mode === "e2e"
      ? "http://127.0.0.1:8788"
      : "http://127.0.0.1:8787";
  if (
    build &&
    (!/^https:\/\/[a-z0-9.-]+$/.test(api) ||
      !/^https:\/\/[a-z0-9.-]+\/(?:[\w.-]+\/)*$/.test(url.href))
  )
    throw Error("Use HTTPS site URL ending in / and API origin without path");
  if (
    process.env.PUBLISH === "yes" &&
    [url.hostname, new URL(api).hostname].some((h) => h.endsWith(".invalid"))
  )
    throw Error("Set both public URLs");
  const base = url.pathname;
  return {
    base,
    build: {
      rolldownOptions: { input: ["index.html", "ambitious/index.html"] },
    },
    define: { __API__: JSON.stringify(api) },
    plugins: [
      react(),
      {
        name: "tracker-shell",
        apply: "build",
        transformIndexHtml(html, ctx) {
          if (ctx.path.endsWith("/ambitious/index.html"))
            return html.replace(
              "<head>",
              `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; img-src 'self' data:; connect-src 'none'">`,
            );
          return html.replace(
            "<head>",
            "<head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; connect-src 'self' " +
              api +
              '">',
          );
        },
        closeBundle() {
          const files = readdirSync("dist", {
            recursive: true,
            withFileTypes: false,
          })
            .map(String)
            .filter((f) => f.includes(".") && f !== "sw.js")
            .map((f) => f.replaceAll("\\", "/"));
          const hash = createHash("sha256");
          for (const f of files.sort()) hash.update(readFileSync("dist/" + f));
          const sw = readFileSync("scripts/sw.js", "utf8");
          writeFileSync(
            "dist/sw.js",
            "const VERSION=" +
              JSON.stringify(hash.update(sw).digest("hex").slice(0, 16)) +
              ", FILES=" +
              JSON.stringify(files) +
              ";\n" +
              sw,
          );
        },
      },
    ],
  };
});
