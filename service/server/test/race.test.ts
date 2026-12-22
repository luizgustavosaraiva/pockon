// News that comes while a request is still looking, before it waits, is told at once and not at the end of the wait.
import { beforeAll, expect, test } from "bun:test";
import { client, migrateDb } from "../src/db";
import { sendNotice, type Sender } from "../src/messages";
import { call, ownerCookie } from "./helpers";

let gadget = { id: "", token: "" }, by: Sender;
const status = async (more: object = {}) =>
  (await call("/api/device/status", { token: gadget.token, body: { version: "0.3.3", ...more } })).json() as any;

beforeAll(async () => {
  await migrateDb();
  const cookie = await ownerCookie();
  gadget = (await (await call("/api/device/register", { body: { board: "Placa", version: "0.3.3" } })).json()) as typeof gadget;
  const { code } = await status({ wantCode: true });
  await call("/api/devices/pair", { cookie, body: { code, name: "Corrida" } });
  const [d] = await client`select owner_id from device where id = ${gadget.id}`;
  by = { userId: d!.owner_id, name: "Teste", keyId: `race:${gadget.id}`, scopes: ["notify", "ask"], gadgets: [gadget.id] };
});

test("a notice that comes after the gadget's request looked, and before it waits", async () => {
  await status({ talks: false });
  // Whether the gadget can talk is read last: with that table held, the request stops right there.
  let asked!: ReturnType<typeof status>;
  await client.begin(async (tx) => {
    await tx`lock table voice_settings in access exclusive mode`;
    asked = status({ talks: false, wait: 3, have: [] });
    for (let held = 0; !held; await Bun.sleep(5))
      held = (await tx`select count(*)::int as n from pg_locks l join pg_class c on c.oid = l.relation
        where c.relname = 'voice_settings' and not l.granted and l.database = (select oid from pg_database where datname = current_database())`)[0]!.n;
    await sendNotice(by, { title: "Na hora" });
  });
  const began = Date.now(), { messages } = await asked;
  expect(messages.map((m: any) => m.title)).toEqual(["Na hora"]);
  expect(Date.now() - began).toBeLessThan(1000);
});
