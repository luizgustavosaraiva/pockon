// The pictures the web asks for: the icons and what shows when a link is shared, made from the design system's dots and
// the page's own gadget. Run it when one of them changes and commit public/.   bun share.ts   (needs magick and chromium)
import { $ } from "bun";
import { words } from "./pixels";
import en from "./src/texts.en.json";
import pt from "./src/texts.pt-BR.json";
const here = (p: string) => new URL(p, import.meta.url).pathname, tmp = (await $`mktemp -d`.text()).trim();

const paths = (await Bun.file(here("img/icon.svg")).text()).match(/<path[\s\S]*<\/svg>/)![0].replace("</svg>", "");
// The drawing is 8 by 10 dots, from (2, 1); each dot is a whole number of pixels, so it is sharp at every size.
async function icon(size: number, dot: number, to: string) {
  const x = Math.round((size - 8 * dot) / 2) - 2 * dot, y = Math.round((size - 10 * dot) / 2) - dot;
  await Bun.write(`${tmp}/i.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#1A1B1E"/><g transform="translate(${x} ${y}) scale(${dot})">${paths}</g></svg>`);
  await $`rsvg-convert ${tmp}/i.svg -o ${to}`;
}
for (const [size, dot] of [[16, 1], [32, 3], [48, 4]] as const) await icon(size, dot, `${tmp}/${size}.png`);
await $`magick ${tmp}/16.png ${tmp}/32.png ${tmp}/48.png ${here("public/favicon.ico")}`;
await icon(180, 13, here("public/apple-touch-icon.png"));
await icon(192, 14, here("public/icon-192.png"));
await icon(512, 38, here("public/icon-512.png"));
await icon(512, 29, here("public/icon-maskable.png")); // inside the circle Android may cut

for (const t of [pt, en]) {
  await Bun.write(`${tmp}/s.html`, `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:I;src:url(file://${here("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")});font-weight:100 900}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:#000;color:#F4F4F2;font:500 28px/1.4 I;overflow:hidden}
div{position:absolute;left:72px;top:0;height:630px;width:560px;display:grid;align-content:center;gap:20px}p{color:#C4C7CE;max-width:440px;margin-top:12px}b{color:#FFC20E;font-weight:600}
img{position:absolute;right:-70px;top:-55px;width:740px}</style>
<img src="file://${here(t.lang === "en" ? "img/hero-en.webp" : "img/hero.webp")}"><div>${words(t.hero_1, 7)}${words(t.hero_2, 7)}<p>${t.share}</p><b>pockon.com</b></div>`);
  await $`chromium --headless --disable-gpu --hide-scrollbars --allow-file-access-from-files --window-size=1200,630 --virtual-time-budget=2000 --screenshot=${tmp}/s.png file://${tmp}/s.html`.quiet();
  await $`magick ${tmp}/s.png -quality 88 ${here(`public/share-${t.lang}.jpg`)}`;
}
await $`rm -r ${tmp}`;
