import { expect, test } from "bun:test";
import { projection, under } from "../src/gadget";

const list = (take: string) => Bun.file(new URL(`../film/${take}.json`, import.meta.url)).json() as Promise<{ size: number; ends: number[]; glass: (number[] | null)[] }>;

test("a point seen on the glass is the point of the screen", async () => {
  for (const take of ["take-1200", "round", "square"])
    for (const at of (await list(take)).glass) {
      if (!at) continue;
      const m = projection(at);
      for (const [i, [u, v]] of [[0, 0], [1, 0], [1, 1], [0, 1]].entries()) {
        const p = under(m, at[i * 2]!, at[i * 2 + 1]!);
        expect(p.x).toBeCloseTo(u!, 5);
        expect(p.y).toBeCloseTo(v!, 5);
      }
    }
});

test("each list tells of its own file, and of the glass in every frame", async () => {
  for (const take of ["take-1200", "take-720", "round", "square"]) {
    const l = await list(take);
    expect(l.glass.length).toBe(l.ends.length);
    expect(Bun.file(new URL(`../film/${take}.bin`, import.meta.url)).size).toBe(l.ends.at(-1)!);
  }
});

test("the gadget draws, and a tap answers it", async () => {
  const bytes = await Bun.file(new URL("../gadget/pockon.wasm", import.meta.url)).arrayBuffer();
  for (const round of [1, 0]) {
    const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: new Proxy({}, { get: () => () => 0 }) as WebAssembly.ModuleImports });
    const g = instance.exports as Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };
    const side = round ? 466 : 240, picture = () => Bun.hash(new Uint8Array(g.memory.buffer, g.pixels!(), side * side * 4));
    const go = (ms: number) => { for (let t = 0; t < ms; t += 20) g.frame!(20); };
    g._initialize!();
    g.begin!(round, 0), g.clock!(9, 41, 0, 1, 28, 11), g.scene!(0), go(600);
    const home = picture();
    g.scene!(3), go(1500);
    const asks = picture();
    expect(asks).not.toBe(home);
    const [x, y] = round ? [306, 345] : [170, 197]; // Aprovar
    g.touch!(1, x!, y!), go(100), g.touch!(0, 0, 0), go(6000);
    expect(picture()).toBe(home);
  }
});
