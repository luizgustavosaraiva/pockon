import { colon, tr, requestLanguage } from "../i18n";
// Plugins from the dashboard to the gadgets (docs/plugins.md). The person picks one that comes with the service or sends
// a file, sees what it asks for, and accepts. The gadget hears of it in its next status answer, downloads the package from
// here, checks its SHA-256 and says how it went. What a plugin does is never known here: a package is only read.
import { and, asc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { device, type GadgetPlugins, platformEvent, pluginJob, pluginPackage } from "../db/schema";
import { env } from "../env";
import { gadgetOf } from "../gadget";
import { BadLink, fromLink, readLink } from "./link";
import { FILE_MAX, gadgetPart, NotAPackage, type Package, picturesOf, readPackage } from "./package";
import { permission } from "./permissions";
import { newer } from "../releases";
import { connect, connected, connectionsOf, disconnect, leave, placeOf, renewTranslators, serversOf, setPlugin } from "./platform";
import { speakersApi } from "./speakers";
import { store, storeFile } from "./store";

const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });
const CHIP_HOST = 0xffff; // the simulator
const STEP = 4096; // what a package takes in the gadget goes in steps of this

const listeners: ((device: string) => void)[] = [];
// Called when a gadget has something to install or remove, so its waiting request answers at once.
export function onPluginsChange(fn: (device: string) => void) {
  listeners.push(fn);
}
const tell = (id: string) => listeners.forEach((fn) => fn(id));

// ---------------------------------------------------------------- the ones that come with the service

const library = new Map<string, { about: Package; file: Uint8Array; pictures: Map<string, Uint8Array> }>();
for (const f of readdirSync(env.libraryDir).filter((f) => f.endsWith(".pockon")).sort()) {
  const file = new Uint8Array(readFileSync(`${env.libraryDir}/${f}`));
  library.set(`library:${f}`, { about: readPackage(file), file, pictures: picturesOf(file) });
}

// The ones of the service and of the store, each plugin once, in its newest version.
function shelf() {
  const best = new Map<string, { id: string; about: Package }>();
  for (const [id, { about }] of [...library, ...store()]) {
    const key = `${about.id}/${about.chip}`, before = best.get(key);
    if (!before || newer(about.version, before.about.version)) best.set(key, { id, about });
  }
  return [...best.values()].sort((a, b) => a.about.id.localeCompare(b.about.id));
}

type Found = { id: string; about: Package; mine: boolean; source?: string | null };

async function packagesOf(userId: string): Promise<Found[]> {
  const mine = await db
    .select({ id: pluginPackage.id, about: pluginPackage.about, source: pluginPackage.source })
    .from(pluginPackage)
    .where(eq(pluginPackage.userId, userId))
    .orderBy(asc(pluginPackage.pluginId));
  return [
    ...shelf().map((p) => ({ ...p, mine: false })),
    ...mine.map((p) => ({ ...p, mine: true })),
  ];
}

// ---------------------------------------------------------------- the gadget's side

const Id = z.string().regex(/^[a-z][a-z0-9-]{1,22}$/);
const Size = z.number().int().min(0).max(0xffffffff);
const Report = z.object({
  chip: z.number().int().min(0).max(0xffff),
  api: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  free: Size,
  largest: Size,
  list: z
    .array(
      z.object({
        id: Id,
        version: z.string().max(16),
        name: z.string().max(64),
        state: z.enum(["on", "off", "failed", "asks"]),
        signed: z.boolean(),
        size: Size,
      }),
    )
    .max(1024),
  // How the last thing asked went.
  done: z.object({ id: z.string().max(64), ok: z.boolean(), why: z.string().max(300).optional() }).optional(),
});

export const gadgetPlugins = new Hono();

gadgetPlugins.post("/plugins", async (c) => {
  const d = await gadgetOf(c);
  if (!d) return c.json(words(tr("error.devices.unknown_gadget_register_again"), "UNKNOWN_DEVICE"), 401);
  const body = Report.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.plugins.index.invalid_plugin_list")), 400);
  const { done, ...plugins } = body.data;
  await db.update(device).set({ plugins }).where(eq(device.id, d.id));
  if (done)
    await db
      .update(pluginJob)
      .set({ state: done.ok ? "done" : "failed", why: done.why ?? null, at: new Date() })
      .where(and(eq(pluginJob.deviceId, d.id), eq(pluginJob.id, done.id)));
  return c.json({ ok: true });
});

// The package of something this gadget was asked to install, and nothing else.
gadgetPlugins.get("/plugins/:job", async (c) => {
  const d = await gadgetOf(c);
  if (!d?.ownerId) return c.json(words(tr("error.devices.unknown_gadget_register_again"), "UNKNOWN_DEVICE"), 401);
  const [job] = await db
    .select()
    .from(pluginJob)
    .where(and(eq(pluginJob.deviceId, d.id), eq(pluginJob.id, c.req.param("job")), eq(pluginJob.what, "install")));
  let file: Uint8Array | undefined;
  try {
    file = job?.packageId ? await fileOf(job.packageId, d.ownerId) : undefined;
  } catch (e) {
    console.error(`store: ${(e as Error).message}`);
    return c.json(words(tr("error.plugins.index.the_store_didnt_respond_try"), "STORE_AWAY"), 424);
  }
  if (!file) return c.json(words(tr("error.plugins.index.this_plugin_is_no_longer")), 404);
  file = gadgetPart(file); // what the store shows stays here
  return new Response(file as Uint8Array<ArrayBuffer>, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(file.length) } });
});

async function fileOf(id: string, userId: string): Promise<Uint8Array | undefined> {
  const known = library.get(id);
  if (known) return known.file;
  if (id.startsWith("store:")) return storeFile(id);
  const where = and(eq(pluginPackage.id, id), eq(pluginPackage.userId, userId));
  return (await db.select({ file: pluginPackage.file }).from(pluginPackage).where(where))[0]?.file;
}

// What the gadget has to do next, for its status answer. One at a time: a plugin takes the whole link while it downloads.
export async function nextJob(d: typeof device.$inferSelect) {
  if (!d.ownerId || !d.plugins) return undefined;
  const [job] = await db
    .select()
    .from(pluginJob)
    .where(and(eq(pluginJob.deviceId, d.id), eq(pluginJob.state, "asked")))
    .orderBy(asc(pluginJob.at))
    .limit(1);
  if (!job) return undefined;
  const { id, what, pluginId, about } = job;
  const name = about?.names[d.language] ?? job.name;
  if (what === "remove" || !about) return { id, do: "remove", plugin: pluginId, name };
  // The person accepted it in the dashboard, where its permissions are shown. One that nobody signed is asked about on the
  // gadget too: whoever gets into the account must not run code of theirs on it.
  return { id, do: "install", plugin: pluginId, name, size: about.size, sha256: about.sha256, allowed: about.signed };
}

// Somebody is answering the gadget's question about a plugin that just came: its waits are short, so the dashboard and the
// plugin's platform know of the answer in a moment.
export async function answering(d: typeof device.$inferSelect) {
  if (!d.plugins?.list.some((p) => p.state === "asks")) return false;
  const since = new Date(Date.now() - 5 * 60 * 1000);
  return (await db.$count(pluginJob, and(eq(pluginJob.deviceId, d.id), eq(pluginJob.what, "install"), gt(pluginJob.at, since)))) > 0;
}

// The gadget left the account: what was asked for it is not its next owner's.
export async function forgetGadgetInPlugins(id: string) {
  await db.delete(pluginJob).where(eq(pluginJob.deviceId, id));
  await leave(id);
  await db.delete(platformEvent).where(eq(platformEvent.deviceId, id));
}

// ---------------------------------------------------------------- the dashboard's side

type Vars = { Variables: { user: Session["user"] | null } };
export const pluginsApi = new Hono<Vars>();

pluginsApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
  await next();
});

const JOB_SHOWN_MS = 10 * 60 * 1000;

// What the store shows of it, in the dashboard's language. A picture's address changes with the file: it is kept for good.
function shown(id: string, { shop, whole }: Package) {
  const { category, words, pictures } = shop!;
  const at = (name: string) => `/api/plugins/${encodeURIComponent(id)}/pictures/${name}?v=${whole!.slice(0, 12)}`;
  const one = (name: string) => (pictures.includes(name) ? at(name) : null);
  return {
    category,
    ...(words[requestLanguage()] ?? words.en!),
    banner: one("banner"),
    hero: one("hero"),
    screens: pictures.filter((n) => /-/.test(n)).map((n) => ({ url: at(n), round: n.startsWith("round") })),
  };
}

async function state(c: Context<Vars>) {
  const me = c.get("user")!.id;
  const gadgets = await db.select().from(device).where(eq(device.ownerId, me)).orderBy(device.pairedAt);
  const jobs = gadgets.length
    ? await db.select().from(pluginJob).where(inArray(pluginJob.deviceId, gadgets.map((d) => d.id)))
    : [];
  const chips = new Set(gadgets.map((d) => d.plugins?.chip));
  const packages = await packagesOf(me), servers = await serversOf(me);
  const names = new Map(packages.map(({ about }) => [about.id, about.names[requestLanguage()] ?? about.names.en]));
  return {
    packages: packages
      // The simulator's packages only show next to a simulator.
      .filter((p) => p.about.chip !== CHIP_HOST || chips.has(CHIP_HOST) || p.mine)
      .map(({ id, about, mine, source }) => ({
        id,
        mine,
        source: source ?? null,
        plugin: about.id,
        name: about.names[requestLanguage()] ?? about.names.en!,
        version: about.version,
        author: about.author,
        icon: about.icon,
        size: about.size,
        signed: about.signed,
        permissions: about.permissions.map(permission),
        shop: about.shop && shown(id, about),
        connect: about.connect && {
          server: placeOf(about.connect, about.id, servers),
          standard: new URL(about.connect.server).origin,
          own: about.connect.own_server,
          ...(about.connect.hosted ? { hosted: about.connect.hosted } : {}),
          code: !!(about.connect.code || about.connect.pair), // the person types a code of the platform, in place of its login page
          ...(about.connect.pair ? { pair: true } : {}), // the code says where the platform is, and what it leaves out the translator asks for
          ...(about.help ? { help: about.help[requestLanguage()] ?? about.help.en } : {}),
        },
      })),
    connections: (await connectionsOf(me)).map(link => ({ ...link, name: names.get(link.plugin) ?? link.name })),
    gadgets: gadgets.map((d) => ({
      id: d.id,
      name: d.name ?? `Pockon ${d.id.slice(0, 4).toUpperCase()}`,
      version: d.version,
      plugins: d.plugins && { free: d.plugins.free, list: d.plugins.list.map((on) => ({
        ...on,
        // The package that is newer than what the gadget has. One nobody reviewed never takes the place of a reviewed one.
        update: packages.find((p) => (p.about.signed || !on.signed) && p.about.id === on.id && p.about.chip === d.plugins!.chip && newer(p.about.version, on.version))?.id ?? null,
      })) },
      jobs: jobs
        .filter((j) => j.deviceId === d.id && (j.state === "asked" || Date.now() - j.at.getTime() < JOB_SHOWN_MS))
        .map((j) => ({ plugin: j.pluginId, name: names.get(j.pluginId) ?? j.name, what: j.what, state: j.state, why: j.why })),
    })),
  };
}

pluginsApi.get("/", async (c) => c.json(await state(c)));

// A file from the person's computer.
pluginsApi.post("/", async (c) => {
  if (Number(c.req.header("content-length") ?? 0) > FILE_MAX)
    return c.json(words(tr("error.plugins.index.this_file_exceeds_the_gadgets"), "TOO_BIG"), 413);
  const file = new Uint8Array(await c.req.arrayBuffer());
  if (file.length > FILE_MAX)
    return c.json(words(tr("error.plugins.index.this_file_exceeds_the_gadgets"), "TOO_BIG"), 413);
  let about: Package;
  try {
    about = readPackage(file);
  } catch (e) {
    if (!(e instanceof NotAPackage) && !(e instanceof RangeError)) throw e;
    return c.json(words(tr("error.plugins.index.this_file_is_damaged_or"), "NOT_A_PACKAGE"), 400);
  }
  return c.json({ added: await keep(c.get("user")!.id, about, file, null), ...(await state(c)) }, 201);
});

async function keep(userId: string, about: Package, file: Uint8Array, source: string | null) {
  const [row] = await db
    .insert(pluginPackage)
    .values({ id: crypto.randomUUID(), userId, pluginId: about.id, chip: about.chip, about, file, source })
    .onConflictDoUpdate({
      target: [pluginPackage.userId, pluginPackage.pluginId, pluginPackage.chip],
      set: { about, file, source, createdAt: new Date() },
    })
    .returning({ id: pluginPackage.id });
  await renewTranslators(about, async () => file, userId);
  return row!.id;
}

// The link of a repository on GitHub. With several plugins in it, all are listed and the person picks.
const LinkBody = z.object({ link: z.string().max(300) });
pluginsApi.post("/link", async (c) => {
  const body = LinkBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.plugins.index.paste_a_github_repository_url")), 400);
  try {
    const link = readLink(body.data.link);
    const all = (await fromLink(link)).map((file) => ({ file, about: readPackage(file) }));
    const ids: string[] = [];
    // One release was asked for by its name: that one stays, and newer ones are not looked for.
    for (const p of all) ids.push(await keep(c.get("user")!.id, p.about, p.file, link.tag ? null : link.repo));
    return c.json({ added: ids.length === 1 ? ids[0] : undefined, count: ids.length, ...(await state(c)) }, 201);
  } catch (e) {
    if (e instanceof BadLink) return c.json(words(e.message, "BAD_LINK"), 400);
    if (e instanceof NotAPackage || e instanceof RangeError)
      return c.json(words(tr("error.plugins.index.the_release_file_is_damaged"), "NOT_A_PACKAGE"), 400);
    throw e;
  }
});

pluginsApi.route("/voices", speakersApi);

pluginsApi.get("/:id/pictures/:name", async (c) => {
  const { id, name } = c.req.param();
  let from = (library.get(id) ?? store().get(id))?.pictures;
  if (!from && !id.includes(":")) {
    const file = await fileOf(id, c.get("user")!.id);
    from = file && picturesOf(file);
  }
  const png = from?.get(name);
  if (!png) return c.json(words(tr("error.plugins.index.this_image_is_no_longer")), 404);
  return new Response(png as Uint8Array<ArrayBuffer>, {
    headers: { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000, immutable" },
  });
});

// The plugin's platform (platform.ts).
pluginsApi.get("/connected", connected);

pluginsApi.post("/:id/connect", async (c) => {
  const p = (await packagesOf(c.get("user")!.id)).find((p) => p.id === c.req.param("id"));
  if (!p) return c.json(words(tr("error.plugins.index.this_plugin_is_no_longer")), 404);
  return connect(c, p.about, () => fileOf(p.id, c.get("user")!.id));
});

pluginsApi.put("/settings/:plugin", async (c) => {
  const p = (await packagesOf(c.get("user")!.id)).find((p) => p.about.id === c.req.param("plugin"));
  if (!p) return c.json(words(tr("error.plugins.index.this_plugin_is_no_longer")), 404);
  return (await setPlugin(c, p.about)) ?? c.json(await state(c));
});

pluginsApi.delete("/connections/:plugin", async (c) => {
  await disconnect(c.get("user")!.id, c.req.param("plugin"), c.req.query("gadget") || null);
  return c.json(await state(c));
});

// Newer versions of the plugins that came by a link. They only show as an update: the person installs it.
export async function refreshLinks() {
  const rows = await db
    .select({ userId: pluginPackage.userId, about: pluginPackage.about, source: pluginPackage.source })
    .from(pluginPackage)
    .where(isNotNull(pluginPackage.source));
  for (const repo of new Set(rows.map((r) => r.source!))) {
    const of = rows.filter((r) => r.source === repo);
    try {
      for (const file of await fromLink({ repo }, of.map((r) => r.about.whole ?? r.about.sha256))) {
        const about = readPackage(file);
        for (const r of of)
          if (r.about.id === about.id && r.about.chip === about.chip && newer(about.version, r.about.version))
            await keep(r.userId, about, file, repo);
      }
    } catch (e) {
      console.error(`plugins: ${repo}: ${(e as Error).message || "not a package"}`); // the others go on
    }
  }
}

/** Follows the store: a gadget may take a new version as soon as it is there, and it speaks with a translator as new. */
export async function translatorsFromStore() {
  for (const { id, about } of shelf()) await renewTranslators(about, () => fileOf(id, ""));
}

const LINKS_EVERY_MS = 6 * 60 * 60 * 1000; // GitHub answers 60 questions an hour to who has no account
export function startLinks() {
  const run = () => void refreshLinks().catch((e) => console.error(`plugins: ${(e as Error).message}`));
  run();
  setInterval(run, LINKS_EVERY_MS).unref();
}

pluginsApi.delete("/:id", async (c) => {
  await db
    .delete(pluginPackage)
    .where(and(eq(pluginPackage.id, c.req.param("id")), eq(pluginPackage.userId, c.get("user")!.id)));
  return c.json(await state(c));
});

const taken = (size: number) => Math.ceil(size / STEP) * STEP;

// Why this package can't go to this gadget, or nothing. The gadget checks it all again.
function refusal(p: Package, d: typeof device.$inferSelect): string | undefined {
  const g: GadgetPlugins | null = d.plugins;
  if (!g) return tr("error.plugins.index.update_pockon_first_this_version");
  if (p.chip !== g.chip) return tr("error.plugins.index.this_plugin_is_for_another");
  if (p.api[0] !== g.api[0] || p.api[1] > g.api[1]) return tr("error.plugins.index.this_plugin_requires_a_different");
  const before = g.list.find((x) => x.id === p.id);
  // At best it takes the place of the version before too; the gadget knows whether that is next to the free room.
  const missing = taken(p.size) - g.largest - (before ? taken(before.size) : 0);
  if (missing > 0) return tr("error.plugins.index.not_enough_space_free_kb", { value: Math.ceil(missing / 1024) });
}

async function ask(d: string, pluginId: string, job: Pick<typeof pluginJob.$inferInsert, "what" | "name" | "about" | "packageId">) {
  const fresh = { about: null, packageId: null, ...job, id: crypto.randomUUID(), state: "asked" as const, why: null, at: new Date() };
  await db
    .insert(pluginJob)
    .values({ deviceId: d, pluginId, ...fresh })
    .onConflictDoUpdate({ target: [pluginJob.deviceId, pluginJob.pluginId], set: fresh });
  tell(d);
}

const Install = z.object({ gadgets: z.array(z.string()).min(1).max(64) });

pluginsApi.post("/:id/install", async (c) => {
  const me = c.get("user")!.id;
  const body = Install.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.plugins.index.choose_a_gadget_to_install")), 400);
  const p = (await packagesOf(me)).find((p) => p.id === c.req.param("id"));
  if (!p) return c.json(words(tr("error.plugins.index.this_plugin_is_no_longer")), 404);
  const to = await db.select().from(device).where(and(eq(device.ownerId, me), inArray(device.id, body.data.gadgets)));
  if (to.length !== new Set(body.data.gadgets).size) return c.json(words(tr("error.devices.gadget_not_found_in_your")), 404);
  for (const d of to) {
    const why = refusal(p.about, d);
    if (why) return c.json(words(`${d.name ?? "Gadget"}${colon(requestLanguage())} ${why}`, "DOES_NOT_FIT"), 409);
  }
  const name = p.about.names[requestLanguage()] ?? p.about.names.en!;
  for (const d of to) await ask(d.id, p.about.id, { what: "install", name, about: p.about, packageId: p.id });
  return c.json(await state(c));
});

pluginsApi.delete("/on/:device/:plugin", async (c) => {
  const [d] = await db
    .select()
    .from(device)
    .where(and(eq(device.id, c.req.param("device")), eq(device.ownerId, c.get("user")!.id)));
  const there = d?.plugins?.list.find((p) => p.id === c.req.param("plugin"));
  if (!d || !there) return c.json(words(tr("error.plugins.index.this_plugin_is_no_longer_2")), 404);
  await ask(d.id, there.id, { what: "remove", name: there.name });
  return c.json(await state(c));
});

// Something asked of a gadget that is off and may never come back.
pluginsApi.delete("/jobs/:device/:plugin", async (c) => {
  const [d] = await db
    .select({ id: device.id })
    .from(device)
    .where(and(eq(device.id, c.req.param("device")), eq(device.ownerId, c.get("user")!.id)));
  if (d) await db.delete(pluginJob).where(and(eq(pluginJob.deviceId, d.id), eq(pluginJob.pluginId, c.req.param("plugin"))));
  return c.json(await state(c));
});
