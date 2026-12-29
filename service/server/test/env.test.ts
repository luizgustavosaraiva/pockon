// What someone who runs their own Pockon types, and the two files they may run it with (docs/self-hosting.md).
import { expect, test } from "bun:test";
import { addressFrom, databaseFrom } from "../src/env";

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
  platform.services.door.networks.default.aliases = ours.services.door.networks.default.aliases; // its name, below
  for (const part of ["computer", "door"]) expect(limits(platform.services[part])).toEqual(limits(ours.services[part]));
  expect(platform.networks).toEqual(ours.networks);
  // The commands' container never gets the volume with the service's secrets.
  for (const part of ["computer", "door"]) expect(platform.services[part].volumes.join()).not.toContain("/keys");
});

test("the database's password may come apart from its address", () => {
  expect(databaseFrom("postgres://postgres@db:5432/pockon", "a/b c")).toBe("postgres://postgres:a%2Fb%20c@db:5432/pockon");
  expect(databaseFrom("postgres://me:mine@db:5432/pockon", "other")).toBe("postgres://me:mine@db:5432/pockon");
  expect(databaseFrom("postgres://me:mine@db:5432/pockon")).toBe("postgres://me:mine@db:5432/pockon");
});

test("two Pockons in one network never answer for each other: the names inside end in the project's", async () => {
  const { services: s } = Bun.YAML.parse(await Bun.file(new URL("../../selfhost/platform.yml", import.meta.url)).text()) as any;
  const own = (part: string) => part + ".${COMPOSE_PROJECT_NAME:-pockon}";
  expect(s.door.networks.default.aliases).toEqual([own("door")]);
  expect(s.pockon.environment.COMPUTER_URL).toBe(`http://${own("door")}:4000`);
  expect(s["pockon-db"].networks.default.aliases).toEqual([own("db")]);
  expect(s.pockon.environment.DATABASE_URL).toBe(`postgres://postgres@${own("db")}:5432/pockon`);
});
