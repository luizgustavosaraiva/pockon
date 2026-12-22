// The database. The first four tables are the login's (better-auth's layout); Pockon's own tables follow.
import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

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

// Talking to the gadget (docs/voice.md): the owner's own key for each speech or model provider. The key is encrypted
// (voice/settings.ts) and never leaves the service; `hint` is its last four characters, so the dashboard can tell it.
export const voiceKey = pgTable(
  "voice_key",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // gemini, openai, elevenlabs, custom
    keyEncrypted: text("key_encrypted"), // null: a server of one's own that asks for none
    hint: text("hint"),
    baseUrl: text("base_url"), // custom only: its address
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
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

// agentes.chat (docs/agentes-chat.md): the owner's login there, made in the browser, and the agent that hold to talk
// speaks with. The login is encrypted (clients/link.ts) and never leaves the service.
export const agentesChat = pgTable("agentes_chat", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  baseUrl: text("base_url").notNull(), // https://agentes.chat, or a server of one's own
  clientId: text("client_id").notNull(), // what this service registered as there
  tokens: text("tokens"), // encrypted; null once the login ended there, until the owner connects again
  decides: boolean("decides").notNull(), // the owner allowed deciding approvals from here
  agentId: text("agent_id"), // null: hold to talk goes to Pockon's own assistant
  agentName: text("agent_name"),
  createdAt: created(),
  updatedAt: updated(),
});

// What was asked from a gadget and has no answer yet: followed until it has one, also after a restart.
export const agentesChatTask = pgTable("agentes_chat_task", {
  id: text("id").primaryKey(), // the task's id there
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  deviceId: text("device_id")
    .notNull()
    .references(() => device.id, { onDelete: "cascade" }),
  agentName: text("agent_name").notNull(),
  createdAt: created(),
});
