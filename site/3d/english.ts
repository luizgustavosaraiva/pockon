// Make the English stills without Blender. The packed frames have the screen off.
// Use the same design system Home as the original Portuguese stills.
import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const file = (name: string) => new URL("../" + name, import.meta.url).pathname;
await $`python3 ${file("3d/faces.py")}`;
const tmp = await mkdtemp(join(tmpdir(), "pockon-stills-"));
try {
  for (const [name, film, index, shape, size] of [
    ["hero", "take-1200", 0, "round", 1200], ["board-round", "round", 30, "round", 640], ["board-square", "square", 14, "square", 640],
  ] as const) {
    const path = file("film/" + film);
    const { ends, glass, size: width } = await Bun.file(path + ".json").json();
    await Bun.write(join(tmp, "frame.webp"), Bun.file(path + ".bin").slice(ends[index - 1] ?? 0, ends[index]));
    const corners = glass[index].map((n: number) => n * width);
    const big = shape === "round" ? 1398 : 1440;
    const to = [[0, 0], [big, 0], [big, big], [0, big]].map(([x, y], i) => `${x},${y} ${corners[i * 2]},${corners[i * 2 + 1]}`).join(" ");
    const args = ["(", file("img/" + shape + "-01-face-en.png"), "-background", "black", "-alpha", "remove", "-filter", "point",
      "-resize", `${big}x${big}`, "-virtual-pixel", "black", "-set", "option:distort:viewport", `${width}x${width}+0+0`, "-distort", "Perspective", to, ")"];
    await $`magick ${tmp}/frame.webp ${args} -compose Screen -composite -resize ${size}x${size} -quality 84 ${file("img/" + name + "-en.webp")}`;
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}
