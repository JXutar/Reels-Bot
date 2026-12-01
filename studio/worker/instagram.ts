// Posting Reels with the Instagram API (Instagram Login or Facebook tokens), done in small steps
// so each per-minute check stays tiny: create container -> (next checks) wait for FINISHED -> publish.
import type { Env } from "./env";
import { getSetting, setSetting } from "./db";

function graph(env: Env, token: string) {
  if (env.MOCK_BASE) return `${env.MOCK_BASE}/graph`;
  return token.startsWith("EAA") ? "https://graph.facebook.com" : "https://graph.instagram.com";
}

async function call(url: string, init: RequestInit = {}) {
  const r = await fetch(url, init);
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(`Instagram: ${data.error?.message || r.status}`);
  return data;
}

export async function igToken(env: Env) {
  return (await getSetting(env, "ig_token")) || env.IG_ACCESS_TOKEN;
}

export async function createContainer(env: Env, videoUrl: string, caption: string, trial: boolean, graduation: string) {
  const token = await igToken(env);
  const body: any = { media_type: "REELS", video_url: videoUrl, caption };
  if (trial) body.trial_params = { graduation_strategy: graduation || "MANUAL" };
  else body.share_to_feed = true;
  const data = await call(`${graph(env, token)}/${env.IG_USER_ID}/media`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return data.id as string;
}

export async function containerStatus(env: Env, id: string) {
  const token = await igToken(env);
  const data = await call(`${graph(env, token)}/${id}?fields=status_code,status`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return { code: data.status_code as string, detail: data.status as string | undefined };
}

export async function publish(env: Env, containerId: string) {
  const token = await igToken(env);
  const data = await call(`${graph(env, token)}/${env.IG_USER_ID}/media_publish`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ creation_id: containerId }),
  });
  return data.id as string;
}

export async function whoami(env: Env) {
  const token = await igToken(env);
  if (token.startsWith("EAA")) {
    return call(`${graph(env, token)}/${env.IG_USER_ID}?fields=id,username`, { headers: { Authorization: `Bearer ${token}` } });
  }
  return call(`${graph(env, token)}/me?fields=user_id,username,account_type`, { headers: { Authorization: `Bearer ${token}` } });
}

/** Instagram Login tokens last 60 days. Renew every ~20 days (token must be 24h+ old) and keep it in the database. */
export async function maybeRefreshToken(env: Env) {
  const token = await igToken(env);
  if (token.startsWith("EAA")) return;
  const last = await getSetting(env, "ig_token_refreshed_at");
  if (last && Date.now() - Date.parse(last) < 20 * 86400_000) return;
  if (!last) { await setSetting(env, "ig_token_refreshed_at", new Date().toISOString()); return; } // first run: start the clock
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/graph` : "https://graph.instagram.com";
  const data = await call(`${base}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
  await setSetting(env, "ig_token", data.access_token);
  await setSetting(env, "ig_token_refreshed_at", new Date().toISOString());
}
