// The page of links (pockon.com/links): where to buy what the owner recommends. The addresses are the owner's own at
// AliExpress, which pays a commission on them, and the page says so. `board` is one Pockon runs on (boards.ts): only
// those are shown as working. Prices in reais, as seen on PRICED.
export const PRICED = "2026-12-28";
type Link = { name: string; maker: string; price: number; go: string; board?: string; inches: number; px: [number, number]; round?: boolean; keys?: boolean; touch?: boolean; group: "works" | "boards" | "gear" };
const at = (code: string) => `https://s.click.aliexpress.com/e/${code}`;
export const LINKS: Link[] = [
  { group: "works", board: "waveshare-154", maker: "Waveshare", name: "ESP32-S3-Touch-LCD-1.54", price: 154.37, go: at("_c3t86UMs"), inches: 1.54, px: [240, 240], touch: true },
  { group: "works", board: "waveshare-amoled-175c", maker: "Waveshare", name: "ESP32-S3-Touch-AMOLED-1.75C", price: 273.99, go: at("_c3uqRtkk"), inches: 1.75, px: [466, 466], round: true, touch: true },
  { group: "boards", maker: "Waveshare", name: "Touch-LCD-1.46", price: 156.99, go: at("_c3ZyL7hA"), inches: 1.46, px: [412, 412], round: true, touch: true },
  { group: "boards", maker: "Waveshare", name: "Touch-LCD-3.49", price: 208.56, go: at("_c2zPF34U"), inches: 3.49, px: [640, 172], touch: true },
  { group: "boards", maker: "Waveshare", name: "Touch-AMOLED-1.8", price: 210.39, go: at("_c3VcnCxA"), inches: 1.8, px: [368, 448], touch: true },
  { group: "boards", maker: "Waveshare", name: "Touch-AMOLED-2.16", price: 215.99, go: at("_c4mXOLve"), inches: 2.16, px: [480, 480], touch: true },
  { group: "boards", maker: "Waveshare", name: "Touch-AMOLED-1.43C", price: 247.59, go: at("_c3ItkgyC"), inches: 1.43, px: [466, 466], round: true, touch: true },
  { group: "boards", maker: "Waveshare", name: "Touch-LCD-1.85B", price: 255.92, go: at("_c3vWE9oy"), inches: 1.85, px: [360, 360], round: true, touch: true },
  { group: "gear", maker: "M5Stack", name: "Cardputer ADV", price: 188.99, go: at("_c3Dab7pm"), inches: 1.14, px: [240, 135], keys: true },
  { group: "gear", maker: "Waveshare", name: "Touch-AMOLED-2.06", price: 257.99, go: at("_c2un4bIo"), inches: 2.06, px: [410, 502], touch: true },
  { group: "gear", maker: "LilyGO", name: "T-Watch-S3", price: 353.79, go: at("_c361TrtO"), inches: 1.54, px: [240, 240], touch: true },
  { group: "gear", maker: "LilyGO", name: "T-Deck Plus", price: 549.71, go: at("_c3yHu7SC"), inches: 2.8, px: [320, 240], keys: true, touch: true },
];
export const shopOf = (board: string) => LINKS.find((l) => l.board === board)!.go;

/** The screen, all of them at one scale (3 px for 1 mm), with its size written on it. */
export function screenOf(l: Link, size: string, words: (text: string, dot: number) => string) {
  const [w, h] = l.px, mm = (l.inches * 25.4) / (l.round ? w : Math.hypot(w, h));
  return `<div class="shape"><div class="glass-of${l.round ? " round" : ""}" style="width:${Math.round(w * mm * 3)}px;height:${Math.round(h * mm * 3)}px">${words(size, 2)}</div>${l.keys ? `<div class="keys" style="width:${Math.max(120, Math.round(w * mm * 3))}px" aria-hidden="true"></div>` : ""}</div>`;
}
