import type { Env } from "./env";

const COOKIE = "rs_session";
const DAYS = 30;

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" },
    false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]!));
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function makeSessionCookie(env: Env): Promise<string> {
  const expires = Date.now() + DAYS * 86400_000;
  const payload = `owner.${expires}`;
  const sig = await hmac(env.SESSION_SECRET, payload);
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function isLoggedIn(req: Request, env: Env): Promise<boolean> {
  const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [who, exp, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!who || !exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await hmac(env.SESSION_SECRET, `${who}.${exp}`));
}

export function passwordOk(env: Env, given: string) {
  const want = (env.STUDIO_PASSWORD || "").trim().replace(/^["']|["']$/g, "");
  return !!want && safeEqual(given.trim(), want);
}

export function engineOk(req: Request, env: Env) {
  const given = req.headers.get("x-engine-secret") || "";
  return !!env.ENGINE_SECRET && safeEqual(given, env.ENGINE_SECRET);
}
