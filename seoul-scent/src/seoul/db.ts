import { initializeWorkflow } from "./workflow-db.js";
import { initializeLiveDesk } from "./live-desk.js";
import { initializeLiveCatalog } from "./live-catalog.js";
import { initializeLiveCommerce } from "./live-commerce.js";
import { initializeLiveContracts } from "./live-contracts.js";
import { initializeLiveSamples } from "./live-samples.js";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export type Role = "admin" | "brand" | "influencer";
export type User = {
  id: number;
  email: string;
  name: string;
  role: Role;
  must_change_password?: number;
  suspended_at?: number;
  username?: string | null;
};
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','brand','influencer')),
      password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      suspended_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_attempts (
      email TEXT PRIMARY KEY, failures INTEGER NOT NULL, locked_until INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_reset_throttle (
      email_hash TEXT PRIMARY KEY, requested_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS password_reset_mail_attempts (
      id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blocked_emails (
      email TEXT PRIMARY KEY, created_at INTEGER NOT NULL, actor_id INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS users_blocked_email_insert BEFORE INSERT ON users
    WHEN EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(NEW.email))
    BEGIN SELECT RAISE(ABORT, 'blocked_email'); END;
    CREATE TRIGGER IF NOT EXISTS users_blocked_email_update BEFORE UPDATE OF email ON users
    WHEN EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(NEW.email))
    BEGIN SELECT RAISE(ABORT, 'blocked_email'); END;
    CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY);
    INSERT OR IGNORE INTO schema_version VALUES (1);
  `);
  if (!(db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).some((column) => column.name === "suspended_at"))
    db.exec("ALTER TABLE users ADD COLUMN suspended_at INTEGER NOT NULL DEFAULT 0");
  initializeWorkflow(db);
  initializeLiveDesk(db);
  initializeLiveCatalog(db);
  initializeLiveCommerce(db);
  initializeLiveContracts(db);
  initializeLiveSamples(db);
  return db;
}
