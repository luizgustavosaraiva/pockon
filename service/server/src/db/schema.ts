// The database. The first four tables are the login's (better-auth's layout); Pockon's own tables follow.
import { bigint, bigserial, boolean, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { Package } from "../plugins/package";

const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updated = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: created(),
  updatedAt: updated(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: created(),
  updatedAt: updated(),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: created(),
  updatedAt: updated(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: created(),
  updatedAt: updated(),
});

export type GadgetPlugins = {
  chip: number;
  api: [number, number];
  free: number; // bytes, in all and in the biggest piece
  largest: number;
  list: { id: string; version: string; name: string; state: "on" | "off" | "failed" | "asks"; signed: boolean; size: number }[];
};

// A gadget. It registers itself the first time it reaches the service and keeps its token (only its hash is here).
// It belongs to nobody until its owner types the code it shows into the dashboard.
export const device = pgTable("device", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
  name: text("name"),
  board: text("board").notNull(),
  version: text("version").notNull(),
  // What the person picked on the gadget (docs/languages.md). Firmware up to 0.3.1 does not say: it is Portuguese.
  language: text("language").notNull().default("pt-BR"),
  // The pairing code on the gadget's screen, while it has no owner. Only its hash; it stops working at expiry.
  pairCodeHash: text("pair_code_hash").unique(),
  pairCodeExpiresAt: timestamp("pair_code_expires_at", { withTimezone: true }),
  // The last status the gadget sent.
  battery: integer("battery"),
  charging: boolean("charging"),
  wifiSsid: text("wifi_ssid"),
  wifiRssi: integer("wifi_rssi"),
  ip: text("ip"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  pairedAt: timestamp("paired_at", { withTimezone: true }),
  // "Find the gadget": the open request (it rings until someone stops it), and how the last one ended.
  findId: text("find_id"),
  findBy: text("find_by"),
  findAt: timestamp("find_at", { withTimezone: true }),
  findEndedHow: text("find_ended_how"),
  findEndedAt: timestamp("find_ended_at", { withTimezone: true }),
  // The board's id (boards/*/board.json): which file of a release fits it.
  model: text("model"),
  // Updates: the version being installed and how it is going (requested, downloading, failed, done).
  updateTo: text("update_to"),
  updateState: text("update_state"),
  updateWhy: text("update_why"),
  updateAt: timestamp("update_at", { withTimezone: true }),
  // What the gadget says of its plugins (docs/plugins.md). Null: its firmware installs none from here.
  plugins: jsonb("plugins").$type<GadgetPlugins>(),
  createdAt: created(),
  updatedAt: updated(),
});

// A key for the API (`/api/v1`, docs/api.md): scripts, ERPs and agents send notices and approvals with it. Made in the
// dashboard and shown once; only its hash is here, and its first characters so the dashboard can tell keys apart.
export const apiToken = pgTable("api_token", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  // What it may do: "notify" (notices), "ask" (approvals). A system that only informs needs no approvals.
  scopes: text("scopes").array().notNull().default(["notify", "ask"]),
  // The gadgets it reaches, by id. Null: every one of the account, those added later too.
  gadgets: text("gadgets").array(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: created(),
});

// One call to the API, to the MCP server or to an agent's hook, for the dashboard's Registros: who, what, how it went. What
// was written in it is not kept here.
export const callLog = pgTable(
  "call_log",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    via: text("via").$type<"api" | "mcp" | "hook">().notNull(),
    by: text("by").notNull(), // the key's or the agent's name, as it was then
    what: text("what").notNull(), // "POST /notify", "pockon_ask"
    status: integer("status").notNull(), // as in HTTP; an MCP tool's error has the code the API would answer
    why: text("why"),
    ms: integer("ms").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("call_log_user").on(t.userId, t.id)],
);

// A notice or an approval on one gadget. One request to the API makes a row per gadget, sharing `groupId`: the first
// answer on any of them closes the others.
export const message = pgTable("message", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  keyId: text("key_id"), // the API key that sent it: its open approvals are counted (messages.ts)
  deviceId: text("device_id")
    .notNull()
    .references(() => device.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // notice, ask
  source: text("source").notNull(), // who sent it, shown above the title ("Claude Code", "ERP")
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  options: text("options").array(), // an ask's buttons, in order
  urgent: boolean("urgent").notNull().default(false),
  // open (on the gadget until seen or answered), seen, answered, closed (answered on another gadget, or cancelled),
  // expired.
  state: text("state").notNull().default("open"),
  answer: integer("answer"), // the option's index
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdAt: created(),
});

// The owner's AI accounts (docs/voice.md): their own key for each provider, apart for each kind. A model account thinks
// the answer, a voice account hears and speaks; the same provider may be both, with one key for each. The key is encrypted
// (voice/settings.ts) and never leaves the service; `hint` is its last four characters, so the dashboard can tell it.
export type AccountKind = "model" | "voice";
export const voiceKey = pgTable(
  "voice_key",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AccountKind>().notNull(),
    provider: text("provider").notNull(), // voice/models.ts and voice/providers.ts have the names
    keyEncrypted: text("key_encrypted"), // null: a server of one's own that asks for none
    hint: text("hint"),
    baseUrl: text("base_url"), // custom only: its address
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.provider] })],
);

// Who hears, who answers and who speaks. A null part was not chosen yet.
export type VoicePart = { provider: string; model: string; voice?: string };
export const voiceSettings = pgTable("voice_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  hear: jsonb("hear").$type<VoicePart>(),
  think: jsonb("think").$type<VoicePart>(),
  speak: jsonb("speak").$type<VoicePart>(),
  updatedAt: updated(),
});

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });

// The plugins a person sent (docs/plugins.md), besides the ones that come with the service. A newer file of the same
// plugin takes the place of the one before.
export const pluginPackage = pgTable(
  "plugin_package",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pluginId: text("plugin_id").notNull(),
    chip: integer("chip").notNull(),
    about: jsonb("about").$type<Package>().notNull(),
    file: bytea("file").notNull(),
    source: text("source"), // the GitHub repository it came from, "owner/name", whose new releases are followed
    createdAt: created(),
  },
  (t) => [uniqueIndex("plugin_package_one").on(t.userId, t.pluginId, t.chip)],
);

// A plugin joined to its platform by the person (plugins/platform.ts). The id is the address its events come to.
export const platformLink = pgTable(
  "platform_link",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pluginId: text("plugin_id").notNull(),
    name: text("name").notNull(),
    server: text("server").notNull(), // the origin, "https://agentes.chat"
    path: text("path").notNull(), // where it takes the messages, as the package accepted said
    clientId: text("client_id").notNull(),
    tokens: text("tokens").notNull(), // encrypted, like the next one (seal.ts)
    secret: text("secret").notNull(), // what the platform signs its events with
    lost: boolean("lost").notNull().default(false), // the platform no longer takes the token: the person connects again
    createdAt: created(),
  },
  (t) => [uniqueIndex("platform_link_one").on(t.userId, t.pluginId)],
);

// What a platform sent and the gadget did not take yet.
export const platformEvent = pgTable(
  "platform_event",
  {
    id: text("id").primaryKey(),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    linkId: text("link_id")
      .notNull()
      .references(() => platformLink.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(), // the platform's, so one sent twice arrives once
    key: text("key"),
    data: text("data").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex("platform_event_one").on(t.linkId, t.deviceId, t.messageId), index("platform_event_next").on(t.deviceId, t.seq)],
);

// Installing or removing a plugin on a gadget: open until the gadget says how it went, then how it went.
export const pluginJob = pgTable(
  "plugin_job",
  {
    deviceId: text("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    pluginId: text("plugin_id").notNull(),
    id: text("id").notNull(),
    what: text("what").$type<"install" | "remove">().notNull(),
    packageId: text("package_id"), // install: a row above, or "library:<file>"
    about: jsonb("about").$type<Package>(), // install: the package the person accepted, by its SHA-256
    name: text("name").notNull(),
    state: text("state").$type<"asked" | "done" | "failed">().notNull().default("asked"),
    why: text("why"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.pluginId] })],
);
