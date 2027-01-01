// The gadget's pixel art on the web: Pockon Pixel text, the system icons and the logo, drawn from the design
// system's own dots (src/design/pixel.json, made by design/dashboard.py). Each dot is a square of `dot` px.
import pixel from "@/design/pixel.json";
import { cn } from "cn";

type Glyph = { w: number; rows: Record<string, string> };
const GLYPHS = pixel.glyphs as Record<string, Glyph>;
const COLORS = pixel.colors as Record<string, string>;
const ICONS = pixel.icons as Record<string, string[]>;

function dots(rows: string[], color: string | undefined, dot: number, dx = 0, dy = 0) {
  const out: React.ReactElement[] = [];
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (!ch || ch === ".") continue;
      const fill = ch === "#" ? (color ?? "currentColor") : COLORS[ch];
      out.push(<rect key={`${dx + c},${dy + r}`} x={(dx + c) * dot} y={(dy + r) * dot} width={dot} height={dot} fill={fill} />);
    }
  });
  return out;
}

// Text in capitals, with its cap top at the top of the box (accents and the cedilla stay inside it).
export function PixelText({ text, dot = 3, className }: { text: string; dot?: number; className?: string }) {
  const chars = [...text.toUpperCase().replace(/\u00a0/g, " ")]; // the font has one space
  const glyphs = chars.map((ch) => GLYPHS[ch] ?? GLYPHS[ch.normalize("NFD")[0]!] ?? GLYPHS["?"]!);
  const accents = chars.some((ch) => "ÁÀÂÃÉÊÍÓÔÕÚ".includes(ch.toUpperCase()));
  const cedilla = chars.some((ch) => ch.toUpperCase() === "Ç");
  const top = accents ? 2 : 0;
  const width = glyphs.reduce((w, g) => w + g.w + 1, 0) - 1;
  const height = top + 7 + (cedilla ? 1 : 0);
  let x = 0;
  const rects = glyphs.flatMap((g, i) => {
    const out = Object.entries(g.rows).flatMap(([r, pat]) => dots([pat], undefined, dot, x, Number(r) + top));
    x += g.w + 1;
    return out.map((el) => ({ ...el, key: `${i}:${el.key}` }));
  });
  return (
    <svg
      role="img"
      aria-label={text}
      className={className}
      width={width * dot}
      height={height * dot}
      viewBox={`0 0 ${width * dot} ${height * dot}`}
      shapeRendering="crispEdges"
      style={{ marginTop: -top * dot }}
    >
      {rects}
    </svg>
  );
}

export function PixelIcon({ name, dot = 3, className, label }: { name: string; dot?: number; className?: string; label?: string }) {
  const rows = ICONS[name];
  if (!rows) return null;
  const w = rows[0]!.length, h = rows.length;
  return (
    <svg
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={className}
      width={w * dot}
      height={h * dot}
      viewBox={`0 0 ${w * dot} ${h * dot}`}
      shapeRendering="crispEdges"
    >
      {dots(rows, undefined, dot)}
    </svg>
  );
}

// A plugin's own icon, as its package has it: a picture, or 16 rows of 16 letters in one line.
export function PixelArt({ art, dot = 2, className }: { art: string; dot?: number; className?: string }) {
  if (art.startsWith("data:image/png;base64,"))
    return <img src={art} alt="" width={16 * dot} height={16 * dot} className={cn("rounded-[22%]", className)} />;
  const rows = Array.from({ length: 16 }, (_, r) => art.slice(r * 16, r * 16 + 16));
  return (
    <svg aria-hidden className={className} width={16 * dot} height={16 * dot} viewBox={`0 0 ${16 * dot} ${16 * dot}`} shapeRendering="crispEdges">
      {dots(rows, undefined, dot)}
    </svg>
  );
}

export function Logo({ dot = 4, className }: { dot?: number; className?: string }) {
  const rows = pixel.logo as string[];
  const w = rows[0]!.length, h = rows.length;
  return (
    <svg aria-hidden className={className} width={w * dot} height={h * dot} viewBox={`0 0 ${w * dot} ${h * dot}`} shapeRendering="crispEdges">
      {dots(rows, undefined, dot)}
    </svg>
  );
}
