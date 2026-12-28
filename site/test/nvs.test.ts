import { expect, test } from "bun:test";
import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NVS_AT, NVS_SIZE, settingsImage, withSettings, type Settings } from "../src/nvs";

const HOME: Settings = { ssid: "Casa da Zoé 2.4", password: "uma senha, com ção", server: "https://pockon.example.com", language: "pt-BR" };

/** The same settings through Espressif's own generator (pip install esp-idf-nvs-partition-gen). */
async function official(s: Settings) {
  const dir = await mkdtemp(join(tmpdir(), "nvs-"));
  try {
    const net = Buffer.alloc(98);
    net.write(s.ssid, 0), net.write(s.password, 33);
    await Bun.write(join(dir, "wifi.bin"), net);
    const rows = ["key,type,encoding,value", "pockon,namespace,,", `lang,data,i32,${s.language === "en" ? 1 : 0}`];
    if (s.server) rows.push(`server,data,string,${s.server}`);
    if (s.ssid) rows.push(`wifi,file,binary,${join(dir, "wifi.bin")}`);
    await Bun.write(join(dir, "in.csv"), rows.join("\n") + "\n");
    await $`${process.env.PYTHON ?? "python3"} -m esp_idf_nvs_partition_gen generate ${dir}/in.csv ${dir}/out.bin ${`0x${NVS_SIZE.toString(16)}`}`.quiet();
    return new Uint8Array(await Bun.file(join(dir, "out.bin")).arrayBuffer());
  } finally {
    await rm(dir, { recursive: true });
  }
}

test.each([
  ["everything", HOME],
  ["an open network, in English, at home", { ssid: "Cafe", password: "", server: "http://192.168.0.10:8080", language: "en" }],
  ["the longest there is", { ssid: "x".repeat(32), password: "y".repeat(64), server: `https://${"z".repeat(59)}.com`, language: "en" }],
  ["no Wi-Fi yet", { ...HOME, ssid: "", password: "" }],
] as [string, Settings][])("the same bytes as Espressif's generator: %s", async (_, s) => {
  const mine = settingsImage(s), theirs = await official(s);
  expect(mine.length).toBe(NVS_SIZE);
  expect(Buffer.from(mine).equals(Buffer.from(theirs))).toBe(true);
});

test("a name or a password that does not fit is refused", () => {
  expect(() => settingsImage({ ...HOME, ssid: "ç".repeat(17) })).toThrow();
  expect(() => settingsImage({ ...HOME, password: "y".repeat(65) })).toThrow();
});

test("only the settings' place changes in the firmware", () => {
  const firmware = new Uint8Array(0x30000).fill(7);
  firmware[0] = 0xe9;
  const out = withSettings(firmware, HOME);
  expect(out.length).toBe(firmware.length);
  expect(out.subarray(0, NVS_AT)).toEqual(firmware.subarray(0, NVS_AT));
  expect(out.subarray(NVS_AT + NVS_SIZE)).toEqual(firmware.subarray(NVS_AT + NVS_SIZE));
  expect(() => withSettings(new Uint8Array(0x30000), HOME)).toThrow();
});
