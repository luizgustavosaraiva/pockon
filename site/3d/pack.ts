// The rendered frames (3d/scroll.py) as the page takes them: one file of WebP pictures, one after the other, so that the
// first can be shown while the others arrive, and a small list of where each starts and where the glass is in it.
// bun 3d/pack.ts <folder of the frames> [stills]   (stills: only the still pictures)
import { $ } from "bun";
import { mkdir, readdir, rm } from "node:fs/promises";
const from = process.argv[2]!, out = new URL("../film/", import.meta.url).pathname, tmp = `${from}/webp`;
await mkdir(out, { recursive: true });
if (process.argv[3] !== "stills") for (const [take, size, quality, name] of [["take", 1200, 80, "take-1200"], ["take", 720, 78, "take-720"], ["round", 800, 82, "round"], ["square", 800, 82, "square"]] as const) {
  const files = (await readdir(`${from}/${take}`)).filter((f) => f.endsWith(".png")).sort();
  await rm(tmp, { recursive: true, force: true }), await mkdir(tmp);
  for (let i = 0; i < files.length; i += 8)
    await Promise.all(files.slice(i, i + 8).map((f) => $`magick ${from}/${take}/${f} -background black -alpha remove -alpha off -resize ${size}x${size} -quality ${quality} -define webp:method=6 ${tmp}/${f}.webp`.quiet()));
  const parts = await Promise.all(files.map((f) => Bun.file(`${tmp}/${f}.webp`).bytes())), ends: number[] = [];
  for (const p of parts) ends.push((ends.at(-1) ?? 0) + p.length);
  await Bun.write(`${out}${name}.bin`, new Blob(parts));
  await Bun.write(`${out}${name}.json`, JSON.stringify({ size, ends, glass: await Bun.file(`${from}/${take}.json`).json() }));
  console.log(name, files.length, "frames", (ends.at(-1)! / 1e6).toFixed(2), "MB");
}
await rm(tmp, { recursive: true, force: true });

// Still pictures, with the design system's Home on the glass: the first the page shows, and the installer's boards.
const img = new URL("../img/", import.meta.url).pathname;
for (const [name, take, n, screen, size] of [["hero", "take", 0, "round", 1200], ["board-round", "round", 30, "round", 640], ["board-square", "square", 14, "square", 640]] as const) {
  const at = ((await Bun.file(`${from}/${take}.json`).json()) as number[][])[n]!.map((v) => v * 1440), side = screen === "round" ? 466 : 240, big = side * (screen === "round" ? 3 : 6);
  const to = [[0, 0], [big, 0], [big, big], [0, big]].map(([x, y], i) => `${x},${y} ${at[i * 2]},${at[i * 2 + 1]}`).join(" ");
  const args = `${from}/${take}/${String(n).padStart(3, "0")}.png -background black -alpha remove -alpha off ( ${img}${screen}-01-face.png -background black -alpha remove -filter point -resize ${big}x${big} -virtual-pixel black -set option:distort:viewport 1440x1440+0+0 -distort Perspective ${to} ) -compose Screen -composite -resize ${size}x${size} -quality 84 ${img}${name}.webp`.split(" ");
  const shape = args.findIndex((a) => a === "Perspective"), end = args.indexOf(")");
  await $`magick ${[...args.slice(0, shape + 1), args.slice(shape + 1, end).join(" "), ...args.slice(end)]}`;
}

// Reuse the packed films so the English stills can also be rebuilt on their own.
await import("./english");
