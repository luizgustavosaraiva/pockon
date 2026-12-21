// The database. The first four tables are the login's (better-auth's layout); Pockon's own tables follow.
import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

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
