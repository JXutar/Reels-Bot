export type Status = "draft" | "rendering" | "ready" | "queued" | "scheduled" | "posting" | "posted" | "rejected" | "failed";

export interface Scene { voice: string; text: string; visual?: string; image?: string; style?: string; hold?: number; pause_after?: number }
export interface Script { title: string; mode: "idea" | "script"; scenes: Scene[]; caption: string; hashtags: string[]; character?: string; source_idea?: string }
export interface Reel {
  id: string; profile: string; title: string; status: Status; script: Script; video_url: string | null;
  scheduled_at: string | null; media_id: string | null; error: string | null; created_at: string; updated_at: string;
  status_at: string; full_caption: string;
}
export interface ReelSummary { id: string; title: string; profile: string; status: Status; scheduled_at: string | null;
  updated_at: string; created_at: string; scenes: number; error: string | null }
export interface Me { writer: string | null; timezone: string; profiles: { name: string; description: string }[]; default_profile: string }

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(path, { ...init, credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init.headers || {}) } });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data.error || `Request failed (${r.status})`, r.status);
  return data as T;
}

export const api = {
  login: (password: string) => req("/api/login", { method: "POST", body: JSON.stringify({ password }) }),
  logout: () => req("/api/logout", { method: "POST" }),
  me: () => req<Me>("/api/me"),
  check: () => req<Record<string, string>>("/api/check", { method: "POST" }),
  reels: () => req<ReelSummary[]>("/api/reels"),
  reel: (id: string) => req<Reel>(`/api/reels/${encodeURIComponent(id)}`),
  draft: (b: { mode: "idea" | "script"; profile: string; seconds?: number; text: string }) =>
    req<Reel>("/api/reels/draft", { method: "POST", body: JSON.stringify(b) }),
  save: (id: string, script: Script) => req<Reel>(`/api/reels/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ script }) }),
  remove: (id: string) => req(`/api/reels/${encodeURIComponent(id)}`, { method: "DELETE" }),
  act: (id: string, action: "render" | "post-now" | "unschedule" | "reject") =>
    req<Reel>(`/api/reels/${encodeURIComponent(id)}/${action}`, { method: "POST" }),
  schedule: (id: string, at: string) => req<Reel>(`/api/reels/${encodeURIComponent(id)}/schedule`, { method: "POST", body: JSON.stringify({ at }) }),
};

export const STATUS_TEXT: Record<Status, string> = {
  draft: "Draft", rendering: "Making video", ready: "Ready to post", queued: "Posting soon",
  scheduled: "Scheduled", posting: "Posting", posted: "Posted", rejected: "Rejected", failed: "Needs attention",
};

export function when(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    .format(new Date(iso));
}
