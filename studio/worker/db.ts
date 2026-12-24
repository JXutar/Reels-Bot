import type { Env, Reel, Script, Status } from "./env";

let ready = false;

export async function ensureSchema(env: Env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS reels (
      id TEXT PRIMARY KEY, profile TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
      script TEXT NOT NULL, video_url TEXT, public_id TEXT, scheduled_at TEXT, container_id TEXT,
      media_id TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, status_at TEXT NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS reels_status ON reels(status, scheduled_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, keys TEXT, ig TEXT, style TEXT,
      session_gen INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS invites (
      code TEXT PRIMARY KEY, note TEXT, created_at TEXT NOT NULL, created_by INTEGER,
      used_by INTEGER, used_at TEXT)`),
  ]);
  // columns added after the first version
  const { results } = await env.DB.prepare(`PRAGMA table_info(reels)`).all();
  const cols = new Set(results.map((r) => r.name as string));
  const adds: D1PreparedStatement[] = [];
  if (!cols.has("user_id")) adds.push(env.DB.prepare(`ALTER TABLE reels ADD COLUMN user_id INTEGER`));
  if (!cols.has("video_expires")) adds.push(env.DB.prepare(`ALTER TABLE reels ADD COLUMN video_expires TEXT`));
  if (adds.length) await env.DB.batch(adds);
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS reels_user ON reels(user_id, created_at)`).run();
  ready = true;
}

export const now = () => new Date().toISOString();
export const VIDEO_DAYS = 30;
export const expiryFrom = (from = Date.now()) => new Date(from + VIDEO_DAYS * 86400_000).toISOString();

function row(r: Record<string, unknown>): Reel {
  return { ...(r as unknown as Reel), script: JSON.parse(r.script as string) as Script };
}

export async function listReels(env: Env, userId: number): Promise<Reel[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM reels WHERE user_id = ? ORDER BY created_at DESC LIMIT 300`)
    .bind(userId).all();
  return results.map(row);
}

export async function getReel(env: Env, id: string): Promise<Reel | null> {
  const r = await env.DB.prepare(`SELECT * FROM reels WHERE id = ?`).bind(id).first();
  return r ? row(r) : null;
}

export async function insertReel(env: Env, id: string, userId: number, profile: string, script: Script): Promise<Reel> {
  const t = now();
  await env.DB.prepare(`INSERT INTO reels (id, user_id, profile, title, status, script, created_at, updated_at, status_at)
                        VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)`)
    .bind(id, userId, profile, script.title, JSON.stringify(script), t, t, t).run();
  return (await getReel(env, id))!;
}

export async function updateScript(env: Env, id: string, script: Script) {
  await env.DB.prepare(`UPDATE reels SET script = ?, title = ?, updated_at = ? WHERE id = ?`)
    .bind(JSON.stringify(script), script.title, now(), id).run();
}

type Fields = Partial<Pick<Reel, "video_url" | "public_id" | "video_expires" | "scheduled_at" | "container_id" | "media_id" | "error">>;

export async function setStatus(env: Env, id: string, status: Status, fields: Fields = {}) {
  const keys = Object.keys(fields) as (keyof Fields)[];
  const sets = ["status = ?", "updated_at = ?", "status_at = ?", ...keys.map((k) => `${k} = ?`)].join(", ");
  const t = now();
  await env.DB.prepare(`UPDATE reels SET ${sets} WHERE id = ?`)
    .bind(status, t, t, ...keys.map((k) => fields[k] ?? null), id).run();
}

/** Change fields without touching the status. */
export async function setFields(env: Env, id: string, fields: Fields) {
  const keys = Object.keys(fields) as (keyof Fields)[];
  if (!keys.length) return;
  await env.DB.prepare(`UPDATE reels SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
    .bind(...keys.map((k) => fields[k] ?? null), now(), id).run();
}

export async function deleteReel(env: Env, id: string) {
  await env.DB.prepare(`DELETE FROM reels WHERE id = ?`).bind(id).run();
}

export async function reelIds(env: Env): Promise<Set<string>> {
  const { results } = await env.DB.prepare(`SELECT id FROM reels`).all();
  return new Set(results.map((r) => r.id as string));
}

export async function byStatus(env: Env, statuses: Status[]): Promise<Reel[]> {
  const q = `SELECT * FROM reels WHERE status IN (${statuses.map(() => "?").join(",")})`;
  const { results } = await env.DB.prepare(q).bind(...statuses).all();
  return results.map(row);
}

/** Reels whose finished video is past its keep-until date (or older reels with no date yet). */
export async function videosToExpire(env: Env, limit = 10): Promise<Reel[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM reels WHERE video_url IS NOT NULL
      AND status NOT IN ('queued','scheduled','posting','rendering')
      AND (video_expires IS NULL OR video_expires <= ?) LIMIT ?`).bind(now(), limit).all();
  return results.map(row);
}

export async function getSetting(env: Env, key: string): Promise<string | null> {
  const r = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first();
  return r ? (r.value as string) : null;
}

export async function setSetting(env: Env, key: string, value: string) {
  await env.DB.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(key, value).run();
}
