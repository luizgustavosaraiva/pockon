// The installer's steps. What the person types stays in this page and goes to the board through the cable.
import { address, type Address } from "./address";
import { canFlash, type Doing, Failed, firmware, flash } from "./flash";
import { withSettings, type Settings } from "./nvs";

type Data = { up: string; demo: boolean; language: Settings["language"]; boards: { id: string; flash: number; name: string }[]; t: Record<string, string> };
const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!;
const { up, demo, language, boards, t }: Data = JSON.parse($("#data").textContent!);
const STEPS = ["board", "panel", "wifi", "install", "link"] as const;
type Step = (typeof STEPS)[number];
const form = (s: Step) => $<HTMLFormElement>(`[data-step=${s}]`);
const box = { address: $<HTMLInputElement>("#address"), ssid: $<HTMLInputElement>("#ssid"), password: $<HTMLInputElement>("#password") };
let board: Data["boards"][number] | undefined, server = "", wifi = true, busy = false;

function go(to: Step, focus = true) {
  const n = STEPS.indexOf(to);
  for (const [i, s] of STEPS.entries()) {
    form(s).hidden = s !== to;
    const mark = $(`[data-at=${s}]`);
    mark.classList.toggle("done", i < n), mark.toggleAttribute("aria-current", i === n);
  }
  if (to === "install") {
    $("#sum-board").textContent = board!.name, $("#sum-panel").textContent = server;
    $("#sum-wifi").textContent = wifi ? box.ssid.value : t.sum_later!;
    if (!demo && !canFlash()) fail("browser");
  }
  if (focus) form(to).querySelector("h2")!.focus();
}

function wrong(of: keyof typeof box, why = "") {
  $(`#${of}-e`).textContent = why && t[why]!;
  box[of].setAttribute("aria-invalid", String(!!why));
  if (why) box[of].focus();
  return !why;
}
const checked = (): Address => address(box.address.value);
const bytes = (s: string) => new TextEncoder().encode(s).length;

for (const [name, input] of Object.entries(box)) input.addEventListener("input", () => wrong(name as keyof typeof box));
box.address.addEventListener("change", () => {
  const a = checked();
  $("#address-n").textContent = a.ok && a.home ? t.at_home! : "";
});
for (const b of document.querySelectorAll("[data-back]"))
  b.addEventListener("click", () => {
    if (!busy) go(STEPS[STEPS.indexOf(b.closest("form")!.dataset.step as Step) - 1]!);
  });

function choose(id: string) {
  board = boards.find((b) => b.id === id) ?? board;
  if (!board) return;
  $<HTMLInputElement>(`input[value="${board.id}"]`).checked = true;
  for (const d of document.querySelectorAll<HTMLElement>("[data-dev]")) d.hidden = d.dataset.dev !== board.id;
}
form("board").addEventListener("change", (e) => choose((e.target as HTMLInputElement).value));
form("board").addEventListener("submit", (e) => (e.preventDefault(), go("panel")));

$("#no-panel").addEventListener("click", () => {
  const more = $("#make-panel");
  more.hidden = !more.hidden;
  $("#no-panel").setAttribute("aria-expanded", String(!more.hidden));
});
form("panel").addEventListener("submit", (e) => {
  e.preventDefault();
  const a = checked();
  if (!wrong("address", a.ok ? "" : `e_${a.why}`) || !a.ok) return;
  server = a.url;
  go("wifi");
});

$("#show").addEventListener("click", () => {
  const shows = box.password.type === "text";
  box.password.type = shows ? "password" : "text";
  $("#show").textContent = shows ? t.show! : t.hide!;
});
$("#later").addEventListener("click", () => ((wifi = false), go("install")));
form("wifi").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = bytes(box.ssid.value), pass = bytes(box.password.value);
  const good = wrong("password", pass && (pass < 8 || pass > 64) ? "e_password" : "");
  if (!wrong("ssid", !name || name > 32 ? "e_ssid" : "") || !good) return;
  wifi = true;
  go("install");
});

const button = form("install").querySelector<HTMLButtonElement>("[type=submit]")!, bar = $("#bar"), failed = $("#fail");
function fail(why: string) {
  bar.hidden = true, failed.hidden = false, $("#erases").hidden = why === "browser";
  failed.querySelector("strong")!.textContent = t[`x_${why}`]!;
  failed.querySelector("p")!.textContent = t[`x_${why}_fix`]!;
  button.textContent = t.again!, button.hidden = why === "browser";
}
function tell(doing: Doing, done: number) {
  bar.hidden = false;
  $("#doing").textContent = t[`p_${doing}`]!, $("#much").textContent = doing === "write" ? `${Math.floor(done * 100)}%` : "";
  bar.style.setProperty("--p", `${done * 100}%`);
}
async function pretend() {
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  tell("open", 0), await wait(900), tell("get", 0), await wait(700);
  for (let p = 0; p <= 100; p += 2) tell("write", p / 100), await wait(60);
  tell("end", 1), await wait(800);
}
const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
form("install").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true, failed.hidden = true;
  for (const b of form("install").querySelectorAll("button")) b.hidden = true;
  addEventListener("beforeunload", leaving);
  try {
    const mine: Settings = { ssid: wifi ? box.ssid.value : "", password: wifi ? box.password.value : "", server, language };
    if (demo) await pretend();
    else await flash(board!, async () => withSettings(await firmware(up, board!.id), mine), tell);
    box.password.value = "";
    $("#l1").textContent = wifi ? t.l_1! : t.l_1_wifi!;
    $<HTMLAnchorElement>("#open").href = server;
    bar.hidden = true;
    go("link");
  } catch (e) {
    console.error(e);
    fail(e instanceof Failed ? e.why : "write");
  } finally {
    busy = false;
    removeEventListener("beforeunload", leaving);
    for (const b of form("install").querySelectorAll("button")) b.hidden = false;
  }
});
form("link").addEventListener("submit", (e) => (e.preventDefault(), (button.textContent = t.go!), go("board")));

choose(new URLSearchParams(location.search).keys().next().value ?? "");
choose(board?.id ?? boards[0]!.id);
go("board", false);
