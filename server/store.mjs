import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { resolve } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createDemoState } from "../shared/demo.mjs";
import {normalizeLiveDrafts} from '../shared/draft-lifecycle.mjs';
const dir = resolve(process.env.GHOST_DATA_DIR || ".data");
mkdirSync(dir, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(resolve(dir, "ghost-mode.sqlite"));
try {
  chmodSync(resolve(dir, "ghost-mode.sqlite"), 0o600);
} catch {}
db.exec(
  "PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS outbox (key TEXT PRIMARY KEY, status TEXT NOT NULL, created_at TEXT NOT NULL);",
);
export function getState() {
  const row = db.prepare("SELECT body FROM workspace WHERE id=1").get();
  if (row) return normalizeLiveDrafts(JSON.parse(row.body));
  const state = createDemoState();
  saveState(state);
  return state;
}
export function saveState(state) {
  db.prepare(
    "INSERT INTO workspace(id,body) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
  ).run(JSON.stringify(state));
  return state;
}
// Connector I/O may finish after an independent preference edit.
export function saveStatePreservingStyles(state){
  const current=getState();
  if((current.styleRevision||0)>(state.styleRevision||0)){
    state.styles=current.styles;state.styleRevision=current.styleRevision;
  }
  return saveState(state);
}
export function getMeta(key) {
  const row = db.prepare("SELECT value FROM meta WHERE key=?").get(key);
  return row ? JSON.parse(row.value) : null;
}
export function setMeta(key, value) {
  db.prepare(
    "INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  ).run(key, JSON.stringify(value));
}
function encryptionKey() {
  const key = process.env.TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-f\d]{64}$/i.test(key))
    throw Error("Set TOKEN_ENCRYPTION_KEY to a 64-character random hex key.");
  return Buffer.from(key, "hex");
}
export function seal(value) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return {
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    body: body.toString("base64"),
  };
}
export function unseal(value) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(value.iv, "hex"),
  );
  decipher.setAuthTag(Buffer.from(value.tag, "hex"));
  return JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(value.body, "base64")),
      decipher.final(),
    ]).toString(),
  );
}
export function claimDelivery(key) {
  try {
    db.prepare("INSERT INTO outbox(key,status,created_at) VALUES(?,?,?)").run(
      key,
      "sending",
      new Date().toISOString(),
    );
    return true;
  } catch {
    return false;
  }
}
export function settleDelivery(key, status) {
  db.prepare("UPDATE outbox SET status=? WHERE key=?").run(status, key);
}
