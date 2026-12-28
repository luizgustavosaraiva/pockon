// Writing a board through its cable, with Espressif's own tool for the browser (esptool-js).
import { ESPLoader, ESPRESSIF_VID, Transport, USB_JTAG_SERIAL_PID } from "esptool-js";

export type Why = "none" | "busy" | "board" | "get" | "write";
export class Failed extends Error {
  constructor(readonly why: Why, cause?: unknown) {
    super(why, { cause });
  }
}
export type Doing = "open" | "get" | "write" | "end";
type Ports = { requestPort(o: { filters: { usbVendorId: number; usbProductId?: number }[] }): Promise<ConstructorParameters<typeof Transport>[0]> };

export const canFlash = () => "serial" in navigator;

/** The board's firmware, checked against what the release says of it. */
export async function firmware(up: string, board: string): Promise<Uint8Array> {
  try {
    const from = new URL(`${up}firmware/`, location.href), list = await fetch(new URL("manifest.json", from), { cache: "no-cache" });
    if (!list.ok) throw new Error(`HTTP ${list.status}`);
    const about = ((await list.json()) as { boards: Record<string, { file: string; sha256: string }> }).boards[board];
    if (!about) throw new Error("no firmware for this board");
    const res = await fetch(new URL(about.file, from));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = new Uint8Array(await res.arrayBuffer()), hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    if (hash.toHex() !== about.sha256) throw new Error("the file came damaged");
    return data;
  } catch (e) {
    throw new Failed("get", e);
  }
}

/** Finds out which board it is before anything is written: the two that Pockon knows differ in how much flash they have. */
export async function flash(board: { flash: number }, image: () => Promise<Uint8Array>, tell: (doing: Doing, done: number) => void) {
  const { serial } = navigator as unknown as { serial: Ports };
  const port = await serial.requestPort({ filters: [{ usbVendorId: ESPRESSIF_VID, usbProductId: USB_JTAG_SERIAL_PID }, { usbVendorId: ESPRESSIF_VID }] }).catch((e) => {
    throw new Failed("none", e);
  });
  const transport = new Transport(port), quiet = { clean() {}, write() {}, writeLine() {} };
  let writing = false;
  try {
    tell("open", 0);
    const loader = new ESPLoader({ transport, baudrate: 921600, terminal: quiet });
    await loader.main();
    if (loader.chip.CHIP_NAME !== "ESP32-S3" || (await loader.detectFlashSize()) !== `${board.flash}MB`) throw new Failed("board");
    tell("get", 0);
    const data = await image();
    writing = true;
    tell("write", 0);
    await loader.writeFlash({
      fileArray: [{ data, address: 0 }], flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: false, compress: true,
      reportProgress: (_, done, all) => tell("write", done / all),
    });
    tell("end", 1);
    await loader.after("hard_reset");
  } catch (e) {
    throw e instanceof Failed ? e : new Failed(writing ? "write" : "busy", e);
  } finally {
    await transport.disconnect().catch(() => {});
  }
}
