// Builds the site into dist/: plain pages, one of each for each language. bun build.ts
//   FIRMWARE=<folder with a release's manifest.json and -full.bin files>  the firmware the installer writes. GitHub does
//   not let a page download a release's files, so they are served from here (.github/workflows/site.yml).
//   DEMO=1  pages to be looked at: the installer shows its steps and writes nothing.
import { cp, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { $ } from "bun";
import pixel from "../service/web/src/design/pixel.json";
import { BOARDS } from "./boards";
import en from "./src/texts.en.json";
import pt from "./src/texts.pt-BR.json";

type Texts = Record<string, string>;
const REPO = "https://github.com/luizgustavosaraiva/pockon", RAW = "https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main";
const here = (p: string) => new URL(p, import.meta.url).pathname, OUT = here("dist/"), DEMO = !!process.env.DEMO;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const missing = [...Object.keys(pt).filter((k) => !(k in en)), ...Object.keys(en).filter((k) => !(k in pt))];
if (missing.length) throw new Error(`not in both languages: ${missing.join(", ")}`);

// ---------------------------------------------------------------- the pixel art, from the design system's own dots

const GLYPHS = pixel.glyphs as unknown as Record<string, { w: number; rows: Record<string, string> }>, COLORS = pixel.colors as Texts;
const row = (line: string, x: number, y: number) => [...line].map((ch, i) => (ch === "." || ch === " " ? "" : `<path d="M${x + i} ${y}h1v1h-1z"${ch === "#" ? "" : ` fill="${COLORS[ch]}"`}/>`)).join("");
const svg = (w: number, h: number, dot: number, body: string, label = "") =>
  `<svg class="px" ${label ? `role="img" aria-label="${esc(label)}"` : "aria-hidden=true"} viewBox="0 0 ${w} ${h}" width="${w * dot}" fill="currentColor" shape-rendering="crispEdges">${body}</svg>`;
function words(text: string, dot: number) {
  let x = 0, body = "";
  for (const ch of text.toUpperCase()) {
    const g = GLYPHS[ch] ?? GLYPHS["?"]!;
    for (const [y, line] of Object.entries(g.rows)) body += row(line, x, Number(y) + 2);
    x += g.w + 1;
  }
  return svg(x - 1, 10, dot, body, text);
}
/** The frames as plain pictures, four in each: a preview is kept where a file of many pictures in one can't be. */
async function sheets(name: string) {
  const list = await Bun.file(here(`film/${name}.json`)).json(), bytes = await Bun.file(here(`film/${name}.bin`)).bytes(), dir = `${OUT}film/${name}/`, ends: number[] = [];
  await mkdir(dir, { recursive: true });
  const all = await mkdtemp(`${tmpdir()}/sheets-`);
  const frames = list.ends.map((_: number, i: number) => `${all}/${i}.webp`) as string[];
  await Promise.all(frames.map((f, i) => Bun.write(f, bytes.subarray(list.ends[i - 1] ?? 0, list.ends[i]))));
  await $`montage ${frames} -tile 2x2 -geometry +0+0 -background black -quality 80 ${dir}%d.webp`.quiet();
  for (let i = 0; i < list.ends.length / 4; i++) ends.push((ends.at(-1) ?? 0) + Bun.file(`${dir}${i}.webp`).size);
  await Bun.write(`${OUT}film/${name}.json`, JSON.stringify({ ...list, ends, sheets: true }));
  await rm(all, { recursive: true });
}
/** Pixel text broken where it fits: a line has at most 17 letters. */
const lines = (text: string, dot: number) =>
  text.split(" ").reduce<string[]>((all, w) => ((all.at(-1) ?? w).length + w.length < 17 && all.length ? [...all.slice(0, -1), `${all.at(-1)} ${w}`] : [...all, w]), []).map((l) => words(l, dot)).join("");
const icon = (name: string, dot: number) => {
  const rows = (pixel.icons as Record<string, string[]>)[name]!;
  return svg(rows[0]!.length, rows.length, dot, rows.map((r, y) => row(r, 0, y)).join(""));
};
const logo = (dot: number) => svg(pixel.logo[0]!.length, pixel.logo.length, dot, pixel.logo.map((r, y) => row(r, 0, y)).join(""), "Pockon");

// ---------------------------------------------------------------- the pages

type Spec = { id: string; title: string; model: string; maker: string; flash_mb: number; psram_mb: number; screen: { diagonal_in: number; width_px: number; height_px: number } };
const specs = new Map<string, Spec>();
for await (const f of new Bun.Glob("*/*/board.json").scan(here("../boards"))) {
  const b = (await Bun.file(here(`../boards/${f}`)).json()) as Spec;
  specs.set(b.id, b);
}
const boards = BOARDS.map((b) => ({ ...b, ...{ spec: specs.get(b.id)! } }));

function page(name: "index" | "install", t: Texts) {
  const root = t.lang === "en" ? "../" : "", up = name === "install" ? `${root}../` : root || "./"; // to the site's first folder
  const home = name === "install" ? "../" : "./", install = name === "install" ? "./" : t.lang === "en" ? "install/" : "instalar/";
  const docs = t.lang === "en" ? "" : ".pt-BR";
  const other = `${up}${t.lang === "en" ? "" : "en/"}${name === "install" ? (t.lang === "en" ? "instalar/" : "install/") : ""}`;
  const still = (b: { screen: string }) => `<img src="${up}img/board-${b.screen}.webp" alt="" width="640" height="640">`;
  const code = (...lines: string[]) => `<div class="code"><pre>${lines.join("\n")}</pre><button class="btn" data-copy type="button">${t.copy}</button></div>`;
  const get = `curl -fsSLO ${RAW}/service/selfhost/install.sh`;
  const where = `<div class="pick" role="tablist" aria-label="${esc(t.panel!)}">
      <button class="btn" role="tab" aria-selected="true" aria-controls="how-home" id="tab-home" type="button">${t.home}</button>
      <button class="btn" role="tab" aria-selected="false" aria-controls="how-server" id="tab-server" type="button">${t.server}</button></div>
    <div class="how" role="tabpanel" id="how-home" aria-labelledby="tab-home"><p>${t.home_for}</p>
      <ol><li><div>${t.home_1} <a href="https://docs.docker.com/engine/install" target="_blank" rel="noopener">${t.docker_go}</a></div></li>
      <li><div>${t.home_2}${code(get, "sh install.sh")}</div></li><li><div>${t.home_3}</div></li></ol><p class="soft small">${t.home_note}</p></div>
    <div class="how" role="tabpanel" id="how-server" aria-labelledby="tab-server" hidden><p>${t.server_for}</p>
      <ol><li><div>${t.server_1}</div></li><li><div>${t.server_2}${code(get, `sh install.sh <mark>${t.address_ex}</mark>`)}</div></li>
      <li><div>${t.server_3}</div></li></ol><p class="soft small">${t.server_note} <a href="${REPO}/blob/main/docs/service${docs}.md">${t.server_note_go}</a></p></div>`;

  const header = `${DEMO && name === "install" ? `<p class="demo">${t.demo}</p>` : ""}<header><a class="logo" href="${home}">${logo(3)}${words("Pockon", 3)}</a>
    ${name === "index" ? `<a href="#boards">${t.nav_boards}</a><a href="#panel">${t.nav_panel}</a>` : ""}
    <a href="${REPO}/blob/main/docs/getting-started${docs}.md">${t.nav_docs}</a><a href="${REPO}">GitHub</a>
    <a class="keep" href="${other}" hreflang="${t.lang === "en" ? "pt-BR" : "en"}">${t.other}</a>
    ${name === "index" ? `<a class="btn" href="${install}">${t.nav_install}</a>` : ""}</header>`;

  // A moment of the scroll: from and to are the take's frames (3d/scroll.py), x where the gadget is, in widths of the window.
  const act = (key: string, scene: string, from: number, to: number, x: number, long: number, body: string) =>
    `<section class="act ${x > 0.5 ? "left" : "right"}" id="${key}" data-scene="${scene}" data-from="${from}" data-to="${to}" data-x="${x}" style="--long:${long}"><div class="say">${body}</div></section>`;
  const moment = (key: string) => `<h2 aria-label="${esc(t[key]!)}">${lines(t[key]!, 5)}</h2><p>${t[`${key}_text`]}</p>`;
  const rows = ["screen", "resolution", "touch", "buttons", "sound", "battery", "memory", "size", "body"] as const;
  const fact = (b: (typeof boards)[number], k: (typeof rows)[number]) =>
    ({ screen: t[`${b.screen}_screen`], resolution: `${b.spec.screen.width_px} × ${b.spec.screen.height_px}`, touch: t.touch_yes, buttons: t[`${b.screen}_buttons`], sound: t.sound_all,
       battery: t[`${b.screen}_battery`], memory: `${b.spec.flash_mb} MB + ${b.spec.psram_mb} MB PSRAM`, size: t[`${b.screen}_size`], body: t[`${b.screen}_body`] })[k];
  const index = () => `${header}<main>
  <div class="film"><div class="stage"><div class="gadget"><img class="poster" src="${up}img/hero.webp" alt="${esc(t.alt_hero!)}" fetchpriority="high"></div></div>
    <div class="acts">${[
      act("hero", "home", 0, 16, 0.7, 1.5, `<h1 aria-label="${esc(t.hero!)}">${words(t.hero_1!, 7)}${words(t.hero_2!, 7)}</h1><p>${t.hero_text}</p><div class="btns"><a class="btn go" href="${install}">${t.hero_go}</a><a class="btn" href="#boards">${t.hero_boards}</a></div>`),
      act("talk", "talk", 56, 82, 0.26, 1.8, moment("talk")),
      act("told", "notice", 108, 128, 0.7, 1.6, moment("told")),
      act("approve", "ask", 150, 178, 0.26, 1.8, moment("approve")),
      act("plugins", "apps", 206, 252, 0.7, 2.4, moment("plugins")),
      act("try", "home", 280, 287, 0.26, 1.6, moment("try")),
    ].join("")}</div></div>
  <section class="band lead" id="boards"><div class="in"><div class="head"><h2>${words(t.boards!, 4)}</h2><p>${t.boards_text}</p></div>
    <div class="boards">${boards.map((b) => `<article class="board"><div class="turn" data-board="${b.screen}"></div><h3>${b.buy.models}</h3>
      <dl>${rows.map((k) => `<div><dt>${t[k]}</dt><dd>${fact(b, k)}</dd></div>`).join("")}</dl>
      <div class="btns"><a class="btn go" href="${install}?${b.id}">${t.install_this}</a><a class="btn" href="${b.buy.url}" target="_blank" rel="noopener">${t.buy}</a></div></article>`).join("")}</div>
    <div class="after"><p>${t.model_note}</p><p><strong>${t.more_boards}</strong> ${t.more_boards_text} <a href="${REPO}/blob/main/docs/adding-a-board${docs}.md">${t.more_boards_go}</a></p></div></div></section>
  <section class="band" id="panel"><div class="in two"><div><div class="head"><h2>${words(t.panel!, 4)}</h2><p>${t.panel_text}</p></div>${where}</div><img src="${up}img/panel.webp" alt="${esc(t.alt_panel!)}" loading="lazy" width="780" height="1553"></div></section>
  <section class="band lead" id="ai"><div class="in"><div class="head"><h2 aria-label="${esc(t.ai!)}">${lines(t.ai!, 4)}</h2><p>${t.ai_text}</p></div>
    <div class="plans">${(["go", "key", "claude", "chatgpt"] as const).map((k, i) => `<div><small${i < 2 ? ' class="on"' : ""}>${i < 2 ? t.ai_now : t.ai_soon}</small><h3>${t[`ai_${k}`]}</h3><p>${t[`ai_${k}_text`]}</p></div>`).join("")}</div><p class="note">${t.ai_voice}</p></div></section>
  <section class="band"><div class="in"><div class="head"><h2>${words(t.faq!, 4)}</h2></div>
    <div class="faq">${[1, 2, 3, 4].map((n) => `<div><h3>${t[`q${n}`]}</h3><p>${t[`a${n}`]}</p></div>`).join("")}</div></div></section>
  </main><script type="module" src="${up}home.js"></script>`;

  const field = (id: string, label: string, more: string) =>
    `<div class="field"><label for="${id}">${label}</label><div><input id="${id}" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="${id}-e" ${more}></div><p class="err" id="${id}-e" role="alert"></p></div>`;
  const acts = (back: boolean, next: string) => `<div class="acts-row">${back ? `<button class="btn" type="button" data-back>${t.back}</button>` : ""}<button class="btn go" type="submit">${next}</button></div>`;
  const setup = () => `${header}<main class="setup"><div><h1 aria-label="${esc(t.i_h!)}">${words(t.i_h!, 4)}</h1>
    <ol class="steps">${["board", "panel", "wifi", "install", "link"].map((s) => `<li data-at="${s}">${t[`s_${s}`]}</li>`).join("")}</ol>
    <form class="step" data-step="board"><h2 tabindex="-1">${t.i_board}</h2><p>${t.i_board_text}</p>
      <div class="choose">${boards.map((b) => `<label><input type="radio" name="board" value="${b.id}">${still(b)}<strong>${b.buy.models}</strong></label>`).join("")}</div>
      <a class="text" href="${home}#boards">${t.no_board}</a>${acts(false, t.next!)}</form>
    <form class="step" data-step="panel" hidden novalidate><h2 tabindex="-1">${t.i_panel}</h2><p>${t.i_panel_text}</p>
      ${field("address", t.address!, `inputmode="url" placeholder="${t.address_ex}"`)}<p class="note" id="address-n"></p>
      <button class="text" type="button" id="no-panel" aria-expanded="false" aria-controls="make-panel">${t.no_panel}</button>
      <div class="more" id="make-panel" hidden><p>${t.no_panel_text}</p><div>${where}</div></div>${acts(true, t.next!)}</form>
    <form class="step" data-step="wifi" hidden novalidate><h2 tabindex="-1">${t.i_wifi}</h2><p>${t.i_wifi_text}</p>
      ${field("ssid", t.ssid!, "")}${field("password", t.password!, `type="password"`).replace("</div><p", `<button type="button" id="show">${t.show}</button></div><p`)}
      <button class="text" type="button" id="later">${t.later}</button>${acts(true, t.next!)}</form>
    <form class="step" data-step="install" hidden><h2 tabindex="-1">${t.i_install}</h2><p>${t.i_install_text}</p>
      <dl><dt>${t.sum_board}</dt><dd id="sum-board"></dd><dt>${t.sum_panel}</dt><dd id="sum-panel"></dd><dt>${t.sum_wifi}</dt><dd id="sum-wifi"></dd></dl>
      <p class="note" id="erases">${t.erases}</p>
      <div class="bar" id="bar" hidden><p role="status"><span id="doing"></span><span id="much"></span></p><div></div></div>
      <div class="fail" id="fail" role="alert" hidden><strong></strong><p></p></div>${acts(true, t.go!)}</form>
    <form class="step" data-step="link" hidden><h2 tabindex="-1">${t.i_link}</h2><p>${t.i_link_text}</p>
      <ol class="links"><li><div id="l1">${t.l_1}</div></li><li><div>${t.l_2}</div></li><li><div>${t.l_3}</div></li></ol><p class="soft small">${t.dark}</p>
      <div class="acts-row"><button class="btn" type="submit">${t.another}</button><a class="btn go" id="open" target="_blank" rel="noopener">${t.open_panel}</a></div></form></div>
    <aside><div class="show">${boards.map((b) => `<div data-dev="${b.id}" hidden>${still(b)}</div>`).join("")}</div>
      <div><h3>${t.need}</h3><ul>${[1, 2, 3, 4].map((n) => `<li>${icon("check", 2)}<span>${t[`n_${n}`]}</span></li>`).join("")}</ul></div></aside></main>
    <script type="application/json" id="data">${JSON.stringify({ up, demo: DEMO, language: t.lang, boards: boards.map((b) => ({ id: b.id, flash: b.spec.flash_mb, name: b.buy.models })), t: Object.fromEntries(Object.entries(t).filter(([k]) => /^(e_|x_|p_|at_home|show|hide|again|go$|l_1|sum_later)/.test(k))) }).replaceAll("<", "\\u003c")}</script>
    <script type="module" src="${up}install.js"></script>`;

  const title = name === "index" ? t.title! : t.i_title!, about = name === "index" ? t.description! : t.i_description!;
  return `<!doctype html><html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>${DEMO ? `<meta name="claude:search" content="${esc(about)}">` : ""}
<meta name="description" content="${esc(about)}"><meta name="theme-color" content="#000000"><link rel="icon" href="${up}img/icon.svg"><link rel="stylesheet" href="${up}style.css">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"></head><body data-up="${up}"${DEMO ? ' data-sheets="1"' : ""}>
${name === "index" ? index() : setup()}
<footer><p>${t.foot}</p><a href="${REPO}">GitHub</a><a href="${REPO}/issues">Issues</a></footer><script type="module" src="${up}page.js"></script></body></html>`;
}

// Where a preview is looked at, a folder does not open its index.html by itself.
const whole = (html: string) => (DEMO ? html.replace(/(<a [^>]*href=")((?!https?:)[^"#?]*\/)?(?=[#?"])/g, (all, a, to) => (to ? `${a}${to}index.html` : all)) : html);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp(here("img"), `${OUT}img`, { recursive: true });
if (DEMO) await Promise.all(["take-1200", "round", "square"].map(sheets));
else await cp(here("film"), `${OUT}film`, { recursive: true });
await cp(here("gadget/pockon.wasm"), `${OUT}pockon.wasm`);
await cp(here("src/style.css"), `${OUT}style.css`);
await cp(here("node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"), `${OUT}inter.woff2`);
const built = await Bun.build({ entrypoints: [here("src/install.ts"), here("src/page.ts"), here("src/home.ts")], outdir: OUT, target: "browser", minify: true });
if (!built.success) throw new AggregateError(built.logs);
for (const [t, folder, install] of [[pt, "", "instalar/"], [en, "en/", "install/"]] as const) {
  await Bun.write(`${OUT}${folder}index.html`, whole(page("index", t)));
  await Bun.write(`${OUT}${folder}${install}index.html`, whole(page("install", t)));
}
if (process.env.FIRMWARE) {
  const from = process.env.FIRMWARE, files = await readdir(from), { version } = (await Bun.file(`${from}/manifest.json`).json()) as { version: string };
  const list: Record<string, { file: string; size: number; sha256: string }> = {};
  for (const { id } of boards) {
    const file = `pockon-${id}-${version}-full.bin`;
    if (!files.includes(file)) throw new Error(`the release has no ${file}`);
    const data = await Bun.file(`${from}/${file}`).bytes();
    list[id] = { file, size: data.length, sha256: new Bun.CryptoHasher("sha256").update(data).digest("hex") };
    await Bun.write(`${OUT}firmware/${file}`, data);
  }
  await Bun.write(`${OUT}firmware/manifest.json`, JSON.stringify({ version, boards: list }));
}
console.log(`site: ${OUT}`);
