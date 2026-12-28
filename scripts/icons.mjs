import { PNG } from "pngjs";
import { writeFileSync } from "node:fs";
for (const n of [192, 512]) {
  const png = new PNG({ width: n, height: n });
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) / n,
      y = Math.floor(i / n) / n;
    const tick =
      Math.abs(y - (x < 0.43 ? x + 0.19 : 1.18 - x * 0.86)) < 0.072 &&
      x > 0.21 &&
      x < 0.79;
    png.data.set(tick ? [255, 255, 255, 255] : [17, 104, 87, 255], i * 4);
  }
  writeFileSync("public/icon-" + n + ".png", PNG.sync.write(png));
}
