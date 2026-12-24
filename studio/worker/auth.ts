import type { Env } from "./env";
import { hmac, safeEqual } from "./crypto";

/** The GitHub render job proves itself with ENGINE_SECRET. */
export function engineOk(req: Request, env: Env) {
  const given = req.headers.get("x-engine-secret") || "";
  return !!env.ENGINE_SECRET && safeEqual(given, env.ENGINE_SECRET);
}

/** Setup code for the very first (admin) account: the STUDIO_PASSWORD secret. Spaces/quotes ignored. */
export function setupCodeOk(env: Env, given: string) {
  const want = (env.STUDIO_PASSWORD || "").trim().replace(/^["']|["']$/g, "");
  return !!want && safeEqual(given.trim(), want);
}

/** Signed, short-lived "state" for the Instagram connect round trip. */
export async function makeState(env: Env, userId: number) {
  const exp = Date.now() + 15 * 60_000;
  return `${userId}.${exp}.${await hmac(env.SESSION_SECRET, `ig-state:${userId}.${exp}`)}`;
}

export async function readState(env: Env, state: string): Promise<number | null> {
  const [id, exp, sig] = (state || "").split(".");
  if (!id || !exp || !sig || Number(exp) < Date.now()) return null;
  return safeEqual(sig, await hmac(env.SESSION_SECRET, `ig-state:${id}.${exp}`)) ? Number(id) : null;
}
