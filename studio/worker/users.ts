// Accounts, invite codes, sessions and each user's private keys.
import type { Env, IgLink, ReelStyle, User, UserKeys } from "./env";
import { checkPassword, decryptJson, encryptJson, friendlyCode, hashPassword, hmac, safeEqual } from "./crypto";
import { defaultStyle, fullStyle } from "./style";
import { getSetting, now, setSetting } from "./db";

type Row = Record<string, any>;

async function fromRow(env: Env, r: Row): Promise<User> {
  return {
    id: r.id as number,
    username: r.username as string,
    is_admin: !!r.is_admin,
    created_at: r.created_at as string,
    keys: await decryptJson<UserKeys>(env.SESSION_SECRET, r.keys, {}),
    ig: await decryptJson<IgLink | null>(env.SESSION_SECRET, r.ig, null),
    style: fullStyle(r.style ? JSON.parse(r.style) : undefined, defaultStyle()),
    session_gen: (r.session_gen as number) || 0,
  };
}

export async function userCount(env: Env): Promise<number> {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users`).first();
  return Number(r?.n || 0);
}

export async function getUser(env: Env, id: number): Promise<User | null> {
  const r = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(id).first();
  return r ? fromRow(env, r) : null;
}

export async function listUsers(env: Env) {
  const { results } = await env.DB.prepare(`SELECT u.id, u.username, u.is_admin, u.created_at, u.ig,
      (SELECT COUNT(*) FROM reels r WHERE r.user_id = u.id) AS reels,
      (SELECT COUNT(*) FROM reels r WHERE r.user_id = u.id AND r.status = 'posted') AS posted
    FROM users u ORDER BY u.created_at`).all();
  const out = [];
  for (const r of results) {
    const ig = await decryptJson<IgLink | null>(env.SESSION_SECRET, r.ig as string, null);
    out.push({ id: r.id, username: r.username, is_admin: !!r.is_admin, created_at: r.created_at,
      instagram: ig?.username || null, reels: r.reels, posted: r.posted });
  }
  return out;
}

/** Users with a connected Instagram, for posting and token renewal. */
export async function usersWithInstagram(env: Env): Promise<User[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM users WHERE ig IS NOT NULL`).all();
  return Promise.all(results.map((r) => fromRow(env, r)));
}

export function validUsername(u: string) { return /^[a-zA-Z0-9_.-]{2,30}$/.test(u); }
export function passwordProblem(p: string) {
  if (p.length < 8) return "Use at least 8 characters for the password.";
  if (p.length > 200) return "That password is too long.";
  return "";
}

export async function createUser(env: Env, username: string, password: string, isAdmin: boolean, style?: ReelStyle) {
  const res = await env.DB.prepare(`INSERT INTO users (username, pass, is_admin, created_at, style) VALUES (?, ?, ?, ?, ?)`)
    .bind(username, await hashPassword(password), isAdmin ? 1 : 0, now(), JSON.stringify(style || defaultStyle())).run();
  return (await getUser(env, Number(res.meta.last_row_id)))!;
}

export async function usernameTaken(env: Env, username: string) {
  return !!(await env.DB.prepare(`SELECT id FROM users WHERE username = ?`).bind(username).first());
}

// ---------------------------------------------------------------- logging in (with a lockout after many misses)
const MAX_FAILS = 8;
const LOCK_MIN = 15;

export async function login(env: Env, username: string, password: string): Promise<{ user?: User; error?: string }> {
  const r = await env.DB.prepare(`SELECT * FROM users WHERE username = ?`).bind(username.trim()).first();
  if (!r) { await checkPassword(password, "pbkdf2$1000$AAAA$AAAA"); return { error: "Wrong username or password." }; }
  if (r.locked_until && Date.parse(r.locked_until as string) > Date.now()) {
    return { error: `Too many wrong tries. Try again after ${LOCK_MIN} minutes.` };
  }
  if (!(await checkPassword(password, r.pass as string))) {
    const fails = Number(r.failed || 0) + 1;
    const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : null;
    await env.DB.prepare(`UPDATE users SET failed = ?, locked_until = ? WHERE id = ?`).bind(lock ? 0 : fails, lock, r.id).run();
    return { error: lock ? `Too many wrong tries. Try again after ${LOCK_MIN} minutes.` : "Wrong username or password." };
  }
  if (r.failed || r.locked_until) await env.DB.prepare(`UPDATE users SET failed = 0, locked_until = NULL WHERE id = ?`).bind(r.id).run();
  return { user: await fromRow(env, r) };
}

export async function setPassword(env: Env, id: number, password: string) {
  // bumping session_gen logs the user out everywhere
  await env.DB.prepare(`UPDATE users SET pass = ?, session_gen = session_gen + 1, failed = 0, locked_until = NULL WHERE id = ?`)
    .bind(await hashPassword(password), id).run();
}

export async function saveKeys(env: Env, id: number, keys: UserKeys) {
  await env.DB.prepare(`UPDATE users SET keys = ? WHERE id = ?`).bind(await encryptJson(env.SESSION_SECRET, keys), id).run();
}

export async function saveIg(env: Env, id: number, ig: IgLink | null) {
  await env.DB.prepare(`UPDATE users SET ig = ? WHERE id = ?`)
    .bind(ig ? await encryptJson(env.SESSION_SECRET, ig) : null, id).run();
}

export async function saveStyle(env: Env, id: number, style: ReelStyle) {
  await env.DB.prepare(`UPDATE users SET style = ? WHERE id = ?`).bind(JSON.stringify(style), id).run();
}

export async function deleteUser(env: Env, id: number) {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM reels WHERE user_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(id),
  ]);
}

// ---------------------------------------------------------------- sessions (signed cookie: user.gen.expires.sig)
const COOKIE = "rs_session";
const DAYS = 30;

export async function sessionCookie(env: Env, user: User): Promise<string> {
  const exp = Date.now() + DAYS * 86400_000;
  const payload = `${user.id}.${user.session_gen}.${exp}`;
  const sig = await hmac(env.SESSION_SECRET, `session:${payload}`);
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function currentUser(req: Request, env: Env): Promise<User | null> {
  const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [id, gen, exp, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!id || !gen || !exp || !sig || Number(exp) < Date.now()) return null;
  if (!safeEqual(sig, await hmac(env.SESSION_SECRET, `session:${id}.${gen}.${exp}`))) return null;
  const user = await getUser(env, Number(id));
  if (!user || user.session_gen !== Number(gen)) return null;
  return user;
}

// ---------------------------------------------------------------- the shared join link
// One code for everyone (in the link). The admin can switch joining off or make a new code.
export async function joinLink(env: Env): Promise<{ code: string; open: boolean }> {
  let code = await getSetting(env, "join_code");
  if (!code) { code = friendlyCode(); await setSetting(env, "join_code", code); }
  return { code, open: (await getSetting(env, "join_open")) !== "0" };
}

export async function setJoin(env: Env, change: { open?: boolean; newCode?: boolean }) {
  if (change.newCode) await setSetting(env, "join_code", friendlyCode());
  if (typeof change.open === "boolean") await setSetting(env, "join_open", change.open ? "1" : "0");
  return joinLink(env);
}

export async function joinCodeOk(env: Env, given: string) {
  const code = await getSetting(env, "join_code");
  if (!code || (await getSetting(env, "join_open")) === "0") return false;
  return safeEqual(given.trim().toUpperCase(), code);
}

// ---------------------------------------------------------------- keys actually used
/** The admin falls back to the Worker's own secrets; everyone else uses only what they saved. */
export function effectiveKeys(env: Env, user: User) {
  const k = user.keys;
  return {
    gemini: k.gemini || (user.is_admin ? env.GEMINI_API_KEY || "" : ""),
    anthropic: user.is_admin ? env.ANTHROPIC_API_KEY || "" : "",
    cf_account: k.cf_account || "",
    cf_token: k.cf_token || "",
  };
}

/** The Worker env as the AI writer should see it for this user. */
export function writerEnv(env: Env, user: User): Env {
  const k = effectiveKeys(env, user);
  return { ...env, GEMINI_API_KEY: k.gemini || undefined, ANTHROPIC_API_KEY: k.anthropic || undefined } as Env;
}

/** Instagram for this user: their connected account, or (admin only) the Worker's IG_* secrets. */
export async function igFor(env: Env, user: User): Promise<IgLink | null> {
  if (user.ig?.token) return user.ig;
  if (user.is_admin && env.IG_ACCESS_TOKEN && env.IG_USER_ID) {
    const legacy = await getSetting(env, "ig_token"); // renewed token from before accounts existed
    return { user_id: env.IG_USER_ID, username: "", token: legacy || env.IG_ACCESS_TOKEN,
      refreshed_at: (await getSetting(env, "ig_token_refreshed_at")) || now() };
  }
  return null;
}

export function mask(v: string | undefined) {
  return v ? `•••• ${v.slice(-4)}` : "";
}
