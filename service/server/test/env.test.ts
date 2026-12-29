// What someone who runs their own Pockon types, and the two files they may run it with (docs/self-hosting.md).
import { expect, test } from "bun:test";
import { addressFrom } from "../src/env";

test("the public address, as people type it", () => {
  for (const [typed, is] of [
    ["https://pockon.example.com", "https://pockon.example.com"],
    [" pockon.example.com/ ", "https://pockon.example.com"],
    ["HTTP://Pockon.example.com:8080/", "http://pockon.example.com:8080"],
    ["192.168.0.10:8080", "http://192.168.0.10:8080"],
    ["localhost:3000", "http://localhost:3000"],
  ]) expect(addressFrom(typed!)).toBe(is!);
  for (const wrong of ["https://example.com/pockon", "https://me@example.com", "not an address", "https://"]) expect(() => addressFrom(wrong)).toThrow("PUBLIC_URL");
});

test("the agent's computer is shut in the same way in both compose files", async () => {
  const read = async (f: string) => Bun.YAML.parse(await Bun.file(new URL(`../../selfhost/${f}`, import.meta.url)).text()) as any;
  const [ours, platform] = [await read("compose.yml"), await read("platform.yml")];
  const limits = ({ networks, read_only, tmpfs, cap_drop, cap_add, security_opt, mem_limit, memswap_limit, cpus, pids_limit, user, command, image }: any) => ({ networks, read_only, tmpfs, cap_drop, cap_add, security_opt, mem_limit, memswap_limit, cpus, pids_limit, user, command, image });
  for (const part of ["computer", "door"]) expect(limits(platform.services[part])).toEqual(limits(ours.services[part]));
  expect(platform.networks).toEqual(ours.networks);
  // The commands' container never gets the volume with the service's secrets.
  for (const part of ["computer", "door"]) expect(platform.services[part].volumes.join()).not.toContain("/keys");
});
