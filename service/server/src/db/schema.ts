// The database. The first four tables are the login's (better-auth's layout); Pockon's own tables follow.
import { CAN, type Can } from "../brain/guard";
import { type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, bigserial, boolean, customType, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { Package } from "../plugins/package";
import type { Effort } from "../voice/efforts";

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
  language: text("language"),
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
  picks: boolean("picks").notNull().default(false), // it can show a question with a list of answers (docs/api.md)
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

// An address that takes whatever JSON a system already sends and makes a notice of it (docs/webhooks.md). The secret is in
// the address: found by its hash, and kept encrypted because the dashboard shows it again. Of what comes, only the last is
// kept, as its fields, for the person to pick from.
export type Field = { path: string; value: string };
export const webhook = pgTable(
  "webhook",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // shown above each notice
    tokenHash: text("token_hash").notNull().unique(),
    sealed: text("sealed").notNull(),
    gadgets: text("gadgets").array(), // as in a key: null for all
    title: text("title"), // with {{path.of.a.field}} inside; null until the person makes the notice
    body: text("body").notNull().default(""),
    onlyPath: text("only_path"), // it only tells when this field
    onlyValue: text("only_value"), // is this
    last: jsonb("last").$type<Field[]>(),
    lastAt: timestamp("last_at", { withTimezone: true }),
    noticeAt: timestamp("notice_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [index("webhook_user").on(t.userId)],
);

// One call to the API, to the MCP server or to an agent's hook, for the dashboard's Registros: who, what, how it went. What
// was written in it is not kept here.
export const callLog = pgTable(
  "call_log",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    via: text("via").$type<"api" | "mcp" | "hook" | "webhook">().notNull(),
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
/** A command on a card: `code` is it, `note` what the rules found, in at most two lines. */
// "file", "failed" and "sent" are of a file on its way to the person: `code` is its link (docs/computer.md).
export type Look = { how: "command" | "danger" | "blocked" | "file" | "failed" | "sent"; code: string; note: string; sheet?: boolean };
// A question of an agent: `notes` go under the options, `many` may be picked, `say` lets the person answer in their own words,
// and `part` is which of several it is ("2 de 3").
export type Question = { notes?: string[]; many?: boolean; say?: boolean; part?: string };
export type Reply = { picks: number[]; said: string | null };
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
  question: jsonb("question").$type<Question>(), // it asks for an answer, not for a yes: `options` is a list, or empty
  reply: jsonb("reply").$type<Reply>(), // what was answered to it
  look: jsonb("look").$type<Look>(), // a command: how the gadget shows it (docs/computer.md)
  urgent: boolean("urgent").notNull().default(false),
  quiet: boolean("quiet").notNull().default(false), // it shows without a sound
  // The work it tells of in short: the gadget reads the whole result aloud when asked (docs/brain.md).
  workId: bigint("work_id", { mode: "number" }).references((): AnyPgColumn => work.id, { onDelete: "set null" }),
  // The recording it tells of: on the gadget that made it, the notice opens the minutes (docs/recorder.md).
  recordingId: text("recording_id").references((): AnyPgColumn => recording.id, { onDelete: "set null" }),
  // open (on the gadget until seen or answered), seen, answered, closed (answered on another gadget, or cancelled),
  // expired.
  state: text("state").notNull().default("open"),
  answer: integer("answer"), // the option's index
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdAt: created(),
});

// The owner's AI accounts (docs/voice.md): their own key for each provider, apart for each kind. A model account thinks the
// answer, one hears and one speaks; the same provider may be all, with a key for each. The key is encrypted
// (voice/settings.ts) and never leaves the service; `hint` is its last four characters, so the dashboard can tell it.
// A decision account judges (typed answers with probabilities) and a search account searches the web (docs/brain.md).
export type AccountKind = "model" | "hear" | "speak" | "decide" | "search";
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
    account: text("account"), // Cloudflare: the account's id, part of its address. An AI plan: the folder with its sign-in
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.provider] })],
);

// Who hears, who answers and who speaks. A null part was not chosen yet.
// `effort`: how hard a model thinks; nobody chose when missing.
export type VoicePart = { provider: string; model: string; voice?: string; effort?: Effort };
export const voiceSettings = pgTable("voice_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  hear: jsonb("hear").$type<VoicePart>(),
  think: jsonb("think").$type<VoicePart>(),
  speak: jsonb("speak").$type<VoicePart>(),
  // The brain's other parts (docs/brain.md). Null: `small` and `work` use what `think` uses, the others are off.
  small: jsonb("small").$type<VoicePart>(),
  work: jsonb("work").$type<VoicePart>(),
  spare: jsonb("spare").$type<VoicePart>(), // answers while a plan is at its limit (docs/ai-plans.md)
  decide: jsonb("decide").$type<VoicePart>(),
  search: jsonb("search").$type<VoicePart>(),
  updatedAt: updated(),
});

// ---------------------------------------------------------------- the brain (docs/brain.md): one for each account

export const brain = pgTable("brain", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  instructions: text("instructions").notNull().default(""), // the owner's own words on how it should be
  timeZone: text("time_zone"), // null: the server's
  remembers: boolean("remembers").notNull().default(true),
  learns: boolean("learns").notNull().default(true), // by itself, after a talk
  proactive: boolean("proactive").notNull().default(true),
  picksModel: boolean("picks_model").notNull().default(true), // the small one for what is simple
  // Its own notices: how many may sound in a day, and the hours when none does (equal: no such hours).
  soundsPerDay: integer("sounds_per_day").notNull().default(3),
  quietFrom: integer("quiet_from").notNull().default(22),
  quietTo: integer("quiet_to").notNull().default(8),
  day: boolean("day").notNull().default(false), // the day's summary
  dayHour: integer("day_hour").notNull().default(9),
  can: jsonb("can").$type<Can>().notNull().default(CAN), // how far it goes by itself on its computer
  lastDay: text("last_day"), // the local date of the last one, and of the last tidying up
  lastTidy: text("last_tidy"),
  // The conversation's older part, in a few lines, and up to which turn it goes.
  summary: text("summary").notNull().default(""),
  summaryTo: bigint("summary_to", { mode: "number" }).notNull().default(0),
  updatedAt: updated(),
});

// `waits`: asked for, and not done before the person's yes.
export type ToolUse = { name: string; about: string; ok: boolean; waits?: boolean; step?: string }; // `step`: in a person's words

// The conversation, the same on every gadget of the account.
export const brainTurn = pgTable(
  "brain_turn",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => device.id, { onDelete: "set null" }), // null: from the dashboard
    talk: text("talk").notNull(), // a new one after an hour of silence
    from: text("from").$type<"person" | "assistant">().notNull(),
    text: text("text").notNull(),
    via: text("via").$type<"talk" | "write" | "work" | "notice">().notNull(),
    tools: jsonb("tools").$type<ToolUse[]>(), // what it did for this answer
    outside: boolean("outside").notNull().default(false), // it read something from outside for it
    model: text("model"),
    ms: integer("ms"),
    good: boolean("good"), // the owner's thumb, in the dashboard
    corrected: boolean("corrected").notNull().default(false), // the person's next words corrected it
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("brain_turn_user").on(t.userId, t.id)],
);

const bytes = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const MEMORY_KINDS = ["rule", "preference", "fact", "decision", "lesson", "how_to"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

// What it remembers. Nothing is written over: a newer one takes the place of the old, which stays as its history until
// the person erases it.
export const memory = pgTable(
  "memory",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<MemoryKind>().notNull(),
    subject: text("subject").notNull(), // what it is about, in plain letters: the same thing has the same subject
    text: text("text").notNull(),
    words: text("words").notNull(), // the text, the subject and other words for it, in plain letters: what search reads
    index: tsvector("index").generatedAlwaysAs((): SQL => sql`to_tsvector('simple', ${memory.words})`),
    quote: text("quote"), // the person's own words it came from
    by: text("by").$type<"person" | "agent">().notNull(), // who said it
    trusted: boolean("trusted").notNull(), // false: it came from outside, a page
    confirmed: boolean("confirmed").notNull().default(false), // the person vouched for it in the dashboard
    pinned: boolean("pinned").notNull().default(false),
    // Archived: out of use, still here to bring back. Forgotten: the person asked by voice; erased for good a week later.
    state: text("state").$type<"active" | "archived" | "forgotten">().notNull().default("active"),
    replacedBy: bigint("replaced_by", { mode: "number" }),
    disputes: bigint("disputes", { mode: "number" }), // says the contrary of this one: the person decides
    offer: text("offer").$type<"open" | "refused">(), // repeated: may become an instruction
    relevance: real("relevance").notNull().default(0.7),
    times: integer("times").notNull().default(1), // how many times it was said, or worked
    uses: integer("uses").notNull().default(0),
    usedAt: timestamp("used_at", { withTimezone: true }),
    turnId: bigint("turn_id", { mode: "number" }), // where it was said
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("memory_user").on(t.userId, t.state), index("memory_index").using("gin", t.index)],
);

// Which memories went into each answer because they matched it.
export const memoryUse = pgTable(
  "memory_use",
  {
    memoryId: bigint("memory_id", { mode: "number" })
      .notNull()
      .references(() => memory.id, { onDelete: "cascade" }),
    turnId: bigint("turn_id", { mode: "number" })
      .notNull()
      .references(() => brainTurn.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.memoryId, t.turnId] }), index("memory_use_turn").on(t.turnId)],
);

// A way of doing something, made from what worked more than once, or written by the owner.
export const skill = pgTable(
  "skill",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    body: text("body").notNull(),
    before: jsonb("before").$type<{ description: string; body: string }>(), // to undo the last change
    learned: boolean("learned").notNull(),
    locked: boolean("locked").notNull().default(false), // it may not change it
    state: text("state").$type<"active" | "archived">().notNull().default("active"),
    uses: integer("uses").notNull().default(0),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("skill_one").on(t.userId, t.name)],
);

export const REPEATS = ["never", "daily", "weekdays", "days", "weekly", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];

export const reminder = pgTable(
  "reminder",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => device.id, { onDelete: "set null" }),
    title: text("title"), // a short name for the screens; null: its text
    text: text("text").notNull(),
    act: boolean("act").notNull().default(false), // something to do at that time, not only to say
    own: boolean("own").notNull().default(false), // its own idea, not asked for
    repeat: text("repeat").$type<Repeat>().notNull().default("never"),
    days: jsonb("days").$type<number[]>(), // with "days": which ones, 0 is Sunday
    times: jsonb("times").$type<string[]>(), // more than one time a day, as "08:00"; null: the time it starts at
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(), // a monthly one on the 31st comes back to the 31st
    nextAt: timestamp("next_at", { withTimezone: true }), // null: it is over, or paused
    paused: boolean("paused").notNull().default(false),
    // Of something to do: it tells only what is new; and once it told something, it is over ("tell me when...").
    newsOnly: boolean("news_only").notNull().default(false),
    once: boolean("once").notNull().default(false),
    lastAt: timestamp("last_at", { withTimezone: true }),
    lastEnd: text("last_end").$type<"told" | "nothing" | "failed">(),
    lastTold: text("last_told"), // what it told last: what is new is new against this
    fails: integer("fails").notNull().default(0), // in a row
    trusts: jsonb("trusts").$type<string[]>().notNull().default([]), // the commands it may run without asking, by their print
    createdAt: created(),
  },
  (t) => [index("reminder_next").on(t.nextAt)],
);

// What the person asked to write down, and their lists. One erased by voice stays a week, to be brought back.
export const note = pgTable(
  "note",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    outside: boolean("outside").notNull().default(false), // written after reading something from outside
    goneAt: timestamp("gone_at", { withTimezone: true }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("note_user").on(t.userId, t.id)],
);

export const list = pgTable(
  "list",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    goneAt: timestamp("gone_at", { withTimezone: true }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("list_user").on(t.userId, t.id)],
);

export const listItem = pgTable(
  "list_item",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    listId: bigint("list_id", { mode: "number" })
      .notNull()
      .references(() => list.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    done: boolean("done").notNull().default(false),
    createdAt: created(),
  },
  (t) => [index("list_item_list").on(t.listId, t.id)],
);

// What a work waits to do outside, exactly as the person is shown it. `doing` is written before it goes: after a restart
// nobody knows whether it was done, so it is never sent again.
export type Call = { service: string; tool: string; input: Record<string, unknown>; state: "asking" | "doing" | "done" };
export type Asking = { id: string; title: string; text: string; options: string[] };

// What the agent did, or was not let do, on its computer (docs/computer.md).
export const ran = pgTable(
  "ran",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    command: text("command").notNull(),
    from: text("from"), // the work it was part of
    end: text("end").$type<"asked" | "free" | "refused" | "blocked">().notNull(),
    why: text("why"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ran_user").on(t.userId, t.id)],
);

// Work that takes long: done behind, its result comes as a card.
/** A file on its way to the person: where it can go (`service`: the connected one that reaches it, when it is not itself), and `chosen`, where they tapped. `failed`: why it did not go. */
export type Handing = { path: string; sheet?: boolean; link: string; note: string; to: { id: string; title: string; service?: string }[]; chosen?: string; failed?: string };
// The short address of a file on the dashboard. It opens with the login of its owner, and with nobody else's.
export const fileLink = pgTable(
  "file_link",
  {
    code: text("code").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("file_link_path").on(t.userId, t.path)],
);
export const work = pgTable(
  "work",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => device.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    request: text("request").notNull(),
    own: boolean("own").notNull().default(false),
    state: text("state").$type<"offered" | "waiting" | "working" | "done" | "failed" | "cancelled">().notNull().default("waiting"),
    doing: text("doing").notNull().default(""),
    tools: jsonb("tools").$type<ToolUse[]>().notNull().default([]),
    result: text("result"),
    why: text("why"),
    tries: integer("tries").notNull().default(0),
    beatAt: timestamp("beat_at", { withTimezone: true }), // who works on it says so: silent for long, another takes it
    call: jsonb("call").$type<Call>(), // it began by one call to a connected service, which waits for a yes
    ask: jsonb("ask").$type<Asking>(), // what the person is being asked now
    reminderId: bigint("reminder_id", { mode: "number" }).references(() => reminder.id, { onDelete: "set null" }), // the routine it is one time of
    offered: boolean("offered").notNull().default(false), // its own idea of the next step: only a yes on the card starts it
    hidden: boolean("hidden").notNull().default(false), // it shows nowhere unless there is something to tell
    source: text("source"), // the site its result came from
    file: jsonb("file").$type<Handing>(), // the file it hands to the person
    createdAt: created(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [index("work_user").on(t.userId, t.id), index("work_open").on(t.state)],
);

// What is done after a talk without anyone waiting: learning from it, putting the older part in a few lines.
export const brainJob = pgTable("brain_job", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  what: text("what").$type<"learn" | "summary">().notNull(),
  turnId: bigint("turn_id", { mode: "number" }),
  tries: integer("tries").notNull().default(0),
  runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
  doneAt: timestamp("done_at", { withTimezone: true }),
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
    // The one gadget it is for, with an account of its own there; none: all the gadgets that have no connection of their own.
    deviceId: text("device_id").references(() => device.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    server: text("server").notNull(), // the origin, "https://agentes.chat"
    path: text("path").notNull(), // where it takes the messages, as the package accepted said
    clientId: text("client_id").notNull(),
    hosts: jsonb("hosts").$type<string[]>(), // the platform's other addresses, as the package accepted named them
    tokens: text("tokens").notNull(), // encrypted, like the next one (seal.ts)
    secret: text("secret").notNull(), // what the platform signs its events with
    lost: boolean("lost").notNull().default(false), // the platform no longer takes the token: the person connects again
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("platform_link_one").on(t.userId, t.pluginId).where(sql`${t.deviceId} is null`),
    uniqueIndex("platform_link_gadget").on(t.deviceId, t.pluginId),
  ],
);

// The translator that a connection's plugin brought (src/translator): the code that runs, and what it asked to keep.
export const platformTranslator = pgTable("platform_translator", {
  linkId: text("link_id")
    .primaryKey()
    .references(() => platformLink.id, { onDelete: "cascade" }),
  version: text("version").notNull(),
  signed: boolean("signed").notNull(),
  code: text("code").notNull(),
  kept: jsonb("kept"),
});

// What the person set for a plugin, whatever gadget it is on. Nothing here: as the package says.
export const pluginSetting = pgTable(
  "plugin_setting",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pluginId: text("plugin_id").notNull(),
    server: text("server").notNull(), // the origin of the person's own server of that platform
  },
  (t) => [primaryKey({ columns: [t.userId, t.pluginId] })],
);

// The voice the person picked for one of those who speak in a plugin (docs/connecting-a-platform.md, Who speaks).
export const pluginVoice = pgTable(
  "plugin_voice",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pluginId: text("plugin_id").notNull(),
    speaker: text("speaker").notNull(),
    provider: text("provider").notNull(), // whose voice it is: another provider has others
    voice: text("voice").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.pluginId, t.speaker] })],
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

export type ServiceRule = "free" | "ask" | "off";
/** A tool as the service described it. `reads`: it says that it changes nothing. `mark` changes with its description. */
export type ServiceTool = { name: string; title: string; about: string; input: Record<string, unknown>; reads: boolean; erases: boolean; mark: string };

// The services the person connected to the brain, by MCP (docs/brain.md, "Services").
export const service = pgTable(
  "service",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // how its tools' names begin, for the model
    title: text("title").notNull(),
    url: text("url").notNull(),
    how: text("how").$type<"open" | "key" | "login">().notNull(),
    header: text("header"), // where the key goes, when not in Authorization
    secret: text("secret"), // sealed (src/seal.ts): the key, or the login
    on: boolean("on").notNull().default(true),
    lost: boolean("lost").notNull().default(false), // it no longer accepts the key or the login
    tools: jsonb("tools").$type<ServiceTool[]>().notNull().default([]),
    rules: jsonb("rules").$type<Record<string, { rule: ServiceRule; mark: string }>>().notNull().default({}), // only what the person chose
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("service_name").on(t.userId, t.name)],
);

// The voice of a sentence already said (voice/kept.ts), for a week: the packets the gadget got, each with its length before
// it. `id` is a digest of the words and of who says them; the words are not here.
export const voiceKept = pgTable(
  "voice_kept",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    audio: bytes("audio").notNull(),
    bytes: integer("bytes").notNull(),
    madeAt: timestamp("made_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.id] }), index("voice_kept_made").on(t.madeAt)],
);

// The voice made for each account with what the server brings (voice/included.ts), in a month as 2026-12 (UTC). What is heard
// again from voice_kept is not in it.
export const voiceUsed = pgTable(
  "voice_used",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    ms: bigint("ms", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);

// ---------------------------------------------------------------- recordings with minutes (docs/recorder.md)

/** What to do with a recording's sound once its minutes are ready. */
export type Keep = "ask" | "never" | "always";
export const recorder = pgTable("recorder", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  keep: text("keep").$type<Keep>().notNull().default("ask"),
});

export type Task = { who: string | null; what: string };
export const recording = pgTable(
  "recording",
  {
    id: text("id").primaryKey(), // made by the gadget, which may have been offline
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => device.id, { onDelete: "set null" }),
    gadget: text("gadget").notNull(), // its name then
    language: text("language").notNull(),
    // live: parts still arrive. writing: all are here, and the minutes are being made.
    state: text("state").$type<"live" | "writing" | "ready" | "failed">().notNull().default("live"),
    why: text("why"),
    ms: integer("ms").notNull().default(0), // of sound: a pause does not count
    title: text("title").notNull().default(""),
    summary: text("summary").notNull().default(""),
    decisions: jsonb("decisions").$type<string[]>().notNull().default([]),
    tasks: jsonb("tasks").$type<Task[]>().notNull().default([]),
    audio: text("audio").$type<"asked" | "kept" | "gone">().notNull().default("asked"),
    audioEndsAt: timestamp("audio_ends_at", { withTimezone: true }), // nobody answered by then: the sound is erased
    tries: integer("tries").notNull().default(0), // in a row that failed
    nextAt: timestamp("next_at", { withTimezone: true }).notNull().defaultNow(),
    heardAt: timestamp("heard_at", { withTimezone: true }).notNull().defaultNow(), // the last news from the gadget
    endedAt: timestamp("ended_at", { withTimezone: true }), // ready or failed
    seenAt: timestamp("seen_at", { withTimezone: true }), // on the gadget
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("recording_user").on(t.userId, t.startedAt), index("recording_device").on(t.deviceId)],
);

// Up to half a minute of it, as the gadget sent it: Opus packets, each with its length before it.
export const recordingPart = pgTable(
  "recording_part",
  {
    recordingId: text("recording_id")
      .notNull()
      .references(() => recording.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(), // from 1
    at: integer("at").notNull(), // ms from the start
    ms: integer("ms").notNull(),
    audio: bytes("audio"), // null: erased
    words: text("words"), // null: not heard yet. The words of parts heard together are in the first of them
  },
  (t) => [primaryKey({ columns: [t.recordingId, t.seq] })],
);
