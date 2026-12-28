// Pixel text, icons and the logo as SVG, from the design system's own dots.
import pixel from "../service/web/src/design/pixel.json";

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const GLYPHS = pixel.glyphs as unknown as Record<string, { w: number; rows: Record<string, string> }>, COLORS = pixel.colors as Record<string, string>;
const row = (line: string, x: number, y: number) => [...line].map((ch, i) => (ch === "." || ch === " " ? "" : `<path d="M${x + i} ${y}h1v1h-1z"${ch === "#" ? "" : ` fill="${COLORS[ch]}"`}/>`)).join("");
const svg = (w: number, h: number, dot: number, body: string, label = "") =>
  `<svg class="px" ${label ? `role="img" aria-label="${esc(label)}"` : "aria-hidden=true"} viewBox="0 0 ${w} ${h}" width="${w * dot}" fill="currentColor" shape-rendering="crispEdges">${body}</svg>`;
export function words(text: string, dot: number) {
  let x = 0, body = "";
  for (const ch of text.toUpperCase()) {
    const g = GLYPHS[ch] ?? GLYPHS["?"]!;
    for (const [y, line] of Object.entries(g.rows)) body += row(line, x, Number(y) + 2);
    x += g.w + 1;
  }
  return svg(x - 1, 10, dot, body, text);
}
/** Pixel text broken where it fits: a line has at most 17 letters. */
export const lines = (text: string, dot: number) =>
  text.split(" ").reduce<string[]>((all, w) => ((all.at(-1) ?? w).length + w.length < 17 && all.length ? [...all.slice(0, -1), `${all.at(-1)} ${w}`] : [...all, w]), []).map((l) => words(l, dot)).join("");
export const icon = (name: string, dot: number) => {
  const rows = (pixel.icons as Record<string, string[]>)[name]!;
  return svg(rows[0]!.length, rows.length, dot, rows.map((r, y) => row(r, 0, y)).join(""));
};
export const logo = (dot: number) => svg(pixel.logo[0]!.length, pixel.logo.length, dot, pixel.logo.map((r, y) => row(r, 0, y)).join(""), "Pockon");
