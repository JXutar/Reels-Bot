// Instagram: connecting accounts and posting Reels, done in small steps so each per-minute check stays tiny:
// create container -> (next checks) wait for FINISHED -> publish.
import type { Env, IgLink } from "./env";

function graph(env: Env, token: string) {
  if (env.MOCK_BASE) return `${env.MOCK_BASE}/graph`;
  return token.startsWith("EAA") ? "https://graph.facebook.com" : "https://graph.instagram.com";
}
const igApi = (env: Env) => (env.MOCK_BASE ? `${env.MOCK_BASE}/igapi` : "https://api.instagram.com");
const igWww = (env: Env) => (env.MOCK_BASE ? `${env.MOCK_BASE}/igwww` : "https://www.instagram.com");

async function call(url: string, init: RequestInit = {}) {
  const r = await fetch(url, init);
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok || data.error || data.error_message) {
    throw new Error(`Instagram: ${data.error?.message || data.error_message || r.status}`);
  }
  return data;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}`, "content-type": "application/json" });

export async function createContainer(env: Env, ig: IgLink, videoUrl: string, caption: string, trial: boolean, graduation: string) {
  const body: any = { media_type: "REELS", video_url: videoUrl, caption };
  if (trial) body.trial_params = { graduation_strategy: graduation || "MANUAL" };
  else body.share_to_feed = true;
  const data = await call(`${graph(env, ig.token)}/${ig.user_id}/media`, {
    method: "POST", headers: auth(ig.token), body: JSON.stringify(body),
  });
  return data.id as string;
}

export async function containerStatus(env: Env, ig: IgLink, id: string) {
  const data = await call(`${graph(env, ig.token)}/${id}?fields=status_code,status`, { headers: auth(ig.token) });
  return { code: data.status_code as string, detail: data.status as string | undefined };
}

export async function publish(env: Env, ig: IgLink, containerId: string) {
  const data = await call(`${graph(env, ig.token)}/${ig.user_id}/media_publish`, {
    method: "POST", headers: auth(ig.token), body: JSON.stringify({ creation_id: containerId }),
  });
  return data.id as string;
}

/** Who a token belongs to: { user_id, username }. For Facebook-style (EAA) tokens the account ID must be given. */
export async function whoami(env: Env, token: string, igUserId?: string): Promise<{ user_id: string; username: string }> {
  if (token.startsWith("EAA")) {
    if (!igUserId) throw new Error("This kind of token needs the Instagram account ID too.");
    const d = await call(`${graph(env, token)}/${igUserId}?fields=id,username`, { headers: auth(token) });
    return { user_id: String(d.id), username: d.username };
  }
  const d = await call(`${graph(env, token)}/me?fields=user_id,username`, { headers: auth(token) });
  return { user_id: String(d.user_id || d.id), username: d.username };
}

/** Instagram Login tokens last 60 days; renew one that's at least a day old. Returns the new link or null. */
export async function refreshIfDue(env: Env, ig: IgLink, everyDays = 20): Promise<IgLink | null> {
  if (ig.token.startsWith("EAA")) return null;
  const age = Date.now() - Date.parse(ig.refreshed_at || "");
  if (Number.isFinite(age) && age < everyDays * 86400_000) return null;
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/graph` : "https://graph.instagram.com";
  const d = await call(`${base}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(ig.token)}`);
  return { ...ig, token: d.access_token, refreshed_at: new Date().toISOString() };
}

// ---------------------------------------------------------------- "Connect Instagram" (Business Login for Instagram)
export const oauthReady = (env: Env) => !!(env.IG_APP_ID && env.IG_APP_SECRET);

export function authorizeUrl(env: Env, redirectUri: string, state: string) {
  const q = new URLSearchParams({
    client_id: env.IG_APP_ID!, redirect_uri: redirectUri, response_type: "code", state,
    scope: "instagram_business_basic,instagram_business_content_publish",
  });
  return `${igWww(env)}/oauth/authorize?${q}`;
}

/** code -> short-lived token -> long-lived (60 day) token -> account details. */
export async function exchangeCode(env: Env, code: string, redirectUri: string): Promise<IgLink> {
  const form = new URLSearchParams({
    client_id: env.IG_APP_ID!, client_secret: env.IG_APP_SECRET!, grant_type: "authorization_code",
    redirect_uri: redirectUri, code: code.replace(/#_$/, ""),
  });
  const short = await call(`${igApi(env)}/oauth/access_token`, { method: "POST", body: form });
  const first = Array.isArray(short.data) ? short.data[0] : short;
  if (!first?.access_token) throw new Error("Instagram didn't return a token.");
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/graph` : "https://graph.instagram.com";
  const long = await call(`${base}/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(env.IG_APP_SECRET!)}` +
    `&access_token=${encodeURIComponent(first.access_token)}`);
  const me = await whoami(env, long.access_token);
  return { user_id: me.user_id, username: me.username, token: long.access_token, refreshed_at: new Date().toISOString() };
}
