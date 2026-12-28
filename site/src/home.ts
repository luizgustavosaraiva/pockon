// The first page: the scroll turns the gadget, and each part of the page is a moment of it.
import { Gadget, type Scene } from "./gadget";

const up = document.body.dataset.up!, english = document.documentElement.lang === "en", calm = matchMedia("(prefers-reduced-motion: reduce)");
const $$ = <T extends HTMLElement = HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)];
const clamp = (x: number) => Math.min(1, Math.max(0, x)), ease = (x: number) => x * x * (3 - 2 * x), mix = (a: number, b: number, k: number) => a + (b - a) * k;

const film = document.querySelector<HTMLElement>(".film")!, stage = film.querySelector<HTMLElement>(".gadget")!;
const acts = $$(".act").map((el) => ({ el, say: el.querySelector<HTMLElement>(".say")!, from: +el.dataset.from!, to: +el.dataset.to!, x: +el.dataset.x!, scene: el.dataset.scene as Scene }));
const main = new Gadget(stage);
let frame = 0, x = acts[0]!.x, act = -1, wide = true;

// Where the scroll is: inside an act the gadget drifts from its `from` to its `to`; from one act to the next it turns.
function where() {
  const high = innerHeight, at = acts.map(({ el }) => el.getBoundingClientRect());
  let i = at.findLastIndex((r) => r.top <= 0);
  if (i < 0) i = 0;
  const here = acts[i]!, next = acts[i + 1], stay = at[i]!.height - high, gone = -at[i]!.top;
  if (gone <= stay || !next) return { frame: mix(here.from, here.to, clamp(gone / Math.max(1, stay))), x: here.x, near: i };
  const k = clamp((gone - stay) / high);
  return { frame: mix(here.to, next.from, k), x: mix(here.x, next.x, ease(k)), near: k > 0.55 ? i + 1 : i };
}

function place() {
  wide = innerWidth > 900;
  for (const g of [main, ...boards.map((b) => b.gadget)]) g.resized();
}

type Board = { gadget: Gadget; el: HTMLElement; lean: number; on: boolean };
const boards: Board[] = $$("[data-board]").map((el) => ({ gadget: new Gadget(el), el, lean: 0.5, on: false }));
for (const b of boards) {
  b.el.closest("article")!.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = b.el.getBoundingClientRect();
    b.lean = clamp((e.clientX - r.left) / r.width);
  });
}

let last = performance.now(), shown = true, scrolled = false;
function loop(now: number) {
  requestAnimationFrame(loop);
  const ms = Math.min(100, now - last);
  last = now;
  if (shown) {
    const to = where(), k = calm.matches || !scrolled ? 1 : 1 - Math.exp(-ms / 90); // the gadget follows the scroll, softly
    frame += ((calm.matches ? acts[to.near]!.from : to.frame) - frame) * k, x += (to.x - x) * k;
    stage.style.transform = wide ? `translate3d(${(x - 0.5) * innerWidth}px, 0, 0)` : "";
    main.frame = frame;
    if (to.near !== act && main.screen) {
      if (act < 0 && !to.near) main.screen.boot();
      else main.screen.scene(acts[to.near]!.scene);
      act = to.near, film.dataset.act = String(act);
    }
    main.draw(ms);
  }
  for (const b of boards) {
    if (!b.on) continue;
    const r = b.el.getBoundingClientRect(), rolled = clamp((innerHeight - r.top) / (innerHeight + r.height));
    const lean = matchMedia("(hover: hover)").matches && b.lean !== 0.5 ? b.lean : rolled;
    b.gadget.frame += ((calm.matches ? 0.3 : lean) * (b.gadget.count - 1) - b.gadget.frame) * (1 - Math.exp(-ms / 140));
    b.gadget.draw(ms);
  }
}
addEventListener("scroll", () => (scrolled = true), { passive: true, once: true });
addEventListener("resize", place);
new IntersectionObserver(([e]) => (shown = e!.isIntersecting)).observe(film);
const near = new IntersectionObserver(
  (all) => {
    for (const e of all) {
      const b = boards.find((b) => b.el === e.target)!;
      if (e.isIntersecting && !b.gadget.screen) void b.gadget.open(up, b.el.dataset.board!, b.el.dataset.board === "round", english).catch(console.error);
      b.on = e.isIntersecting;
    }
  },
  { rootMargin: "300px" },
);
for (const b of boards) near.observe(b.el);

place();
main.open(up, document.body.dataset.sheets || innerWidth * devicePixelRatio > 1100 ? "take-1200" : "take-720", true, english).then(() => film.classList.add("live"), console.error);
requestAnimationFrame(loop);
