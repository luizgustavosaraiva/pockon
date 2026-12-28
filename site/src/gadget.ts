// A gadget on the page: a body rendered beforehand (film/), turned by a number, and on its glass a live screen: the
// firmware's own, in WebAssembly (gadget/web.c), that shows the visitor's time and answers to their finger.

type Core = {
  memory: WebAssembly.Memory; _initialize(): void; begin(round: number, english: number): void; pixels(): number;
  clock(hour: number, min: number, sec: number, wday: number, mday: number, mon: number): void;
  touch(down: number, x: number, y: number): void; scene(which: number): void; frame(ms: number): number; boot(ms: number): number;
};
export const SCENE = { home: 0, talk: 1, notice: 2, ask: 3, apps: 4 } as const;
export type Scene = keyof typeof SCENE;

let compiled: Promise<WebAssembly.Module> | undefined;
const load = (up: string) => (compiled ??= fetch(`${up}pockon.wasm`).then(async (r) => WebAssembly.compile(await r.arrayBuffer())));

export class Screen {
  readonly side: number;
  readonly canvas = document.createElement("canvas");
  private readonly small = document.createElement("canvas");
  private constructor(private readonly core: Core, readonly round: boolean) {
    this.side = this.small.width = this.small.height = round ? 466 : 240;
    this.canvas.width = this.canvas.height = this.side * (round ? 2 : 4); // big, so its dots stay sharp when it is laid in perspective
    this.canvas.className = round ? "glass round" : "glass";
  }
  static async make(up: string, round: boolean, english: boolean) {
    const nothing = new Proxy({}, { get: () => () => 0 }) as WebAssembly.ModuleImports; // no files, no console: the core uses none
    const core = (await WebAssembly.instantiate(await load(up), { wasi_snapshot_preview1: nothing })).exports as unknown as Core;
    core._initialize();
    core.begin(+round, +english);
    const s = new Screen(core, round);
    s.time();
    return s;
  }
  private time() {
    const d = new Date();
    this.core.clock(d.getHours(), d.getMinutes(), d.getSeconds(), d.getDay(), d.getDate(), d.getMonth());
  }
  private booting = -1;
  private talked = 0;
  private now: Scene = "home";
  boot() {
    this.booting = 0;
  }
  scene(which: Scene) {
    this.booting = -1, this.now = which, this.talked = 0;
    this.core.scene(SCENE[which]);
  }
  touch(down: boolean, x = 0, y = 0) {
    if (this.booting < 0) this.core.touch(+down, Math.round(x * this.side), Math.round(y * this.side));
  }
  tick(ms: number) {
    let drew: number;
    if (this.booting >= 0) {
      drew = 1;
      if (!this.core.boot((this.booting += ms))) this.scene("home");
    } else {
      this.time();
      if (this.now === "talk" && (this.talked += ms) > 13500) this.scene("talk"); // the demonstration again
      drew = this.core.frame(ms);
    }
    if (!drew) return;
    const n = this.side, data = new ImageData(new Uint8ClampedArray(this.core.memory.buffer, this.core.pixels(), n * n * 4), n, n);
    this.small.getContext("2d")!.putImageData(data, 0, 0);
    const c = this.canvas.getContext("2d")!;
    c.imageSmoothingEnabled = false;
    c.drawImage(this.small, 0, 0, this.canvas.width, this.canvas.height);
  }
}

// ---------------------------------------------------------------- the frames

// `sheets`: the frames come as pictures of their own, four in each (a preview, where only plain pictures can be kept).
type List = { size: number; ends: number[]; glass: (number[] | null)[]; sheets?: boolean };
export class Film {
  private bytes = new Uint8Array(0);
  private have = 0;
  private readonly made = new Map<number, ImageBitmap>();
  private readonly making = new Set<number>();
  private constructor(readonly list: List, private readonly ready: () => void) {
    this.bytes = new Uint8Array(list.ends.at(-1)!);
  }
  static async open(url: string, ready: () => void) {
    const film = new Film((await (await fetch(`${url}.json`)).json()) as List, ready);
    void film.fill(film.list.sheets ? film.list.ends.map((_, i) => `${url}/${i}.webp`) : [`${url}.bin`]);
    return film;
  }
  get count() {
    return this.list.glass.length;
  }
  private async fill(urls: string[]) {
    for (const url of urls) {
      const body = (await fetch(url)).body!.getReader();
      for (let part = await body.read(); !part.done; part = await body.read()) {
        this.bytes.set(part.value, this.have);
        this.have += part.value.length;
        this.ready();
      }
    }
  }
  /** The frame, or the nearest one there is; it asks for the right one, and `ready` says when to look again. */
  at(n: number): { picture: ImageBitmap; n: number } | undefined {
    for (const k of [n, n + 1, n - 1, n + 2, n + 3]) this.make(k);
    let best: number | undefined;
    for (const k of this.made.keys()) if (best === undefined || Math.abs(k - n) < Math.abs(best - n)) best = k;
    if (best === undefined) return;
    const picture = this.made.get(best)!;
    this.made.delete(best), this.made.set(best, picture); // the last used stays the longest
    return { picture, n: best };
  }
  private make(n: number) {
    if (n < 0 || n >= this.count || this.made.has(n) || this.making.has(n) || this.making.size > 6) return;
    const { sheets, ends, size } = this.list, k = sheets ? n >> 2 : n;
    if (ends[k]! > this.have) return;
    this.making.add(n);
    const file = new Blob([this.bytes.subarray(ends[k - 1] ?? 0, ends[k])], { type: "image/webp" });
    void (sheets ? createImageBitmap(file, (n & 1) * size, ((n >> 1) & 1) * size, size, size) : createImageBitmap(file)).then((picture) => {
      this.making.delete(n), this.made.set(n, picture);
      for (const [k, old] of this.made) {
        if (this.made.size <= 24) break;
        old.close(), this.made.delete(k);
      }
      this.ready();
    });
  }
}

// ---------------------------------------------------------------- the glass, in perspective

/** The projection that takes the unit square to four corners (x, y each, clockwise from the top left). */
export function projection([x0, y0, x1, y1, x2, y2, x3, y3]: number[]) {
  const dx1 = x1! - x2!, dx2 = x3! - x2!, sx = x0! - x1! + x2! - x3!, dy1 = y1! - y2!, dy2 = y3! - y2!, sy = y0! - y1! + y2! - y3!;
  const d = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / d, h = (dx1 * sy - sx * dy1) / d;
  return [x1! - x0! + g * x1!, x3! - x0! + h * x3!, x0!, y1! - y0! + g * y1!, y3! - y0! + h * y3!, y0!, g, h];
}
/** The point of the unit square seen at x, y. */
export function under([a, b, c, d, e, f, g, h]: number[], x: number, y: number) {
  const p = a! - g! * x, q = b! - h! * x, r = d! - g! * y, s = e! - h! * y, u = x - c!, v = y - f!, det = p * s - q * r;
  return { x: (u * s - q * v) / det, y: (p * v - u * r) / det };
}

export class Gadget {
  frame = 0;
  private readonly picture = document.createElement("canvas");
  private film?: Film;
  private seen = -1;
  private stale = true;
  private map?: number[];
  screen?: Screen;
  constructor(readonly box: HTMLElement) {
    this.picture.className = "body";
    this.picture.ariaHidden = "true";
    box.append(this.picture);
  }
  async open(up: string, name: string, round: boolean, english: boolean) {
    const [film, screen] = await Promise.all([Film.open(`${up}film/${name}`, () => (this.stale = true)), Screen.make(up, round, english)]);
    this.film = film, this.screen = screen;
    screen.canvas.setAttribute("aria-hidden", "true");
    this.box.append(screen.canvas);
    this.listen(screen);
  }
  get count() {
    return this.film?.count ?? 1;
  }
  resized() {
    this.stale = true, this.seen = -1;
  }
  private listen(screen: Screen) {
    let held = false;
    const at = (e: PointerEvent) => {
      const r = this.box.getBoundingClientRect(), p = under(this.map!, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      return [p.x, p.y] as const;
    };
    const c = screen.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (!this.map || e.button) return;
      held = true, c.setPointerCapture(e.pointerId), screen.touch(true, ...at(e));
    });
    c.addEventListener("pointermove", (e) => held && screen.touch(true, ...at(e)));
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) c.addEventListener(end, () => held && ((held = false), screen.touch(false)));
    c.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  draw(ms: number) {
    this.screen?.tick(ms);
    const n = Math.round(this.frame);
    if (!this.film || (!this.stale && n === this.seen)) return;
    this.stale = false;
    const got = this.film.at(n);
    if (!got || got.n === this.seen) return;
    this.seen = got.n;
    const side = Math.min(this.film.list.size, Math.round(this.box.clientWidth * devicePixelRatio));
    if (this.picture.width !== side) this.picture.width = this.picture.height = side;
    this.picture.getContext("2d")!.drawImage(got.picture, 0, 0, side, side);
    const glass = this.film.list.glass[got.n], canvas = this.screen!.canvas;
    canvas.hidden = !glass, this.map = undefined;
    if (!glass) return;
    const m = (this.map = projection(glass)), [a, b, c, d, e, f, g, h] = m as [number, number, number, number, number, number, number, number], w = this.box.clientWidth, s = canvas.width;
    canvas.style.transform = `matrix3d(${[(a * w) / s, (d * w) / s, 0, g / s, (b * w) / s, (e * w) / s, 0, h / s, 0, 0, 1, 0, c * w, f * w, 0, 1].join()})`;
  }
}
