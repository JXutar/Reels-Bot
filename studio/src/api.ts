export type Status = "draft" | "rendering" | "ready" | "queued" | "scheduled" | "posting" | "posted" | "rejected" | "failed";

export interface Media { url: string; public_id: string; kind: "image" | "video" | "audio"; name?: string }
export interface Scene {
  voice: string; text: string; visual?: string; image?: string; style?: string; hold?: number; pause_after?: number; media?: Media;
}
export interface CaptionStyle { font: string; size: "S" | "M" | "L"; color: string; highlight: string; position: "under" | "over" | "bottom"; uppercase: boolean }
export interface BrandStyle { handle: string; logo: Media | null; end_card: string; bg: string; accent: string; art_style: string }
export interface ReelStyle { caption: CaptionStyle; music: { track: Media | null; volume: number }; brand: BrandStyle }
export interface Script {
  title: string; mode: "idea" | "script"; scenes: Scene[]; caption: string; hashtags: string[];
  character?: string; source_idea?: string; style: ReelStyle;
}
export interface Reel {
  id: string; profile: string; title: string; status: Status; script: Script; video_url: string | null;
  download_url: string | null; video_expires: string | null;
  scheduled_at: string | null; media_id: string | null; error: string | null; created_at: string; updated_at: string;
  status_at: string; full_caption: string;
}
export interface ReelSummary { id: string; title: string; profile: string; status: Status; scheduled_at: string | null;
  updated_at: string; created_at: string; scenes: number; error: string | null; has_video: boolean }
export interface Me {
  user: { id: number; username: string; is_admin: boolean };
  writer: string | null; timezone: string; profiles: { name: string; description: string }[]; default_profile: string;
  fonts: Record<string, string>; setup: { instagram: string | null; writer: boolean; pictures: boolean };
  ig_connect: boolean; uploads: boolean; video_days: number;
}
export interface Settings {
  keys: { gemini: string; cf_account: string; cf_token: string };
  fallback: { gemini: boolean } | null;
  instagram: { username: string; user_id: string; via: "connected" | "worker-secrets" } | null;
  style: ReelStyle;
}
export interface AdminData {
  users: { id: number; username: string; is_admin: boolean; created_at: string; instagram: string | null; reels: number; posted: number }[];
  join: { code: string; open: boolean };
}

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(path, { ...init, credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init.headers || {}) } });
  const data: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(data.error || `Request failed (${r.status})`, r.status);
  return data as T;
}
const post = <T,>(path: string, b?: unknown) => req<T>(path, { method: "POST", body: b === undefined ? undefined : JSON.stringify(b) });
const put = <T,>(path: string, b: unknown) => req<T>(path, { method: "PUT", body: JSON.stringify(b) });
const rid = (id: string) => `/api/reels/${encodeURIComponent(id)}`;

export const api = {
  status: () => req<{ needs_setup: boolean }>("/api/status"),
  setup: (b: { code: string; username: string; password: string }) => post("/api/setup", b),
  signup: (b: { code: string; username: string; password: string }) => post("/api/signup", b),
  login: (username: string, password: string) => post("/api/login", { username, password }),
  logout: () => post("/api/logout"),
  me: () => req<Me>("/api/me"),
  check: () => post<Record<string, string>>("/api/check"),

  settings: () => req<Settings>("/api/settings"),
  saveKeys: (b: { gemini?: string; cf_account?: string; cf_token?: string; clear?: string[] }) => put("/api/settings/keys", b),
  saveStyle: (style: ReelStyle) => put<{ style: ReelStyle }>("/api/settings/style", { style }),
  changePassword: (current: string, next: string) => post("/api/settings/password", { current, next }),
  igStart: () => post<{ url: string }>("/api/ig/start"),
  igToken: (token: string, user_id?: string) => post<{ username: string }>("/api/ig/token", { token, user_id }),
  igDisconnect: () => post("/api/ig/disconnect"),

  signUpload: (kind: Media["kind"]) => post<{ url: string; fields: Record<string, string> }>("/api/uploads/sign", { kind }),
  discard: (media: Media) => post("/api/uploads/discard", { media }),

  admin: () => req<AdminData>("/api/admin"),
  setJoin: (b: { open?: boolean; new_code?: boolean }) => post<{ code: string; open: boolean }>("/api/admin/join", b),
  resetUser: (id: number) => post<{ password: string }>(`/api/admin/users/${id}/reset`),
  removeUser: (id: number) => req(`/api/admin/users/${id}`, { method: "DELETE" }),

  reels: () => req<ReelSummary[]>("/api/reels"),
  reel: (id: string) => req<Reel>(rid(id)),
  draft: (b: { mode: "idea" | "script"; profile: string; seconds?: number; text: string }) => post<Reel>("/api/reels/draft", b),
  save: (id: string, script: Script) => put<Reel>(rid(id), { script }),
  remove: (id: string) => req(rid(id), { method: "DELETE" }),
  act: (id: string, action: "render" | "post-now" | "unschedule" | "reject") => post<Reel>(`${rid(id)}/${action}`),
  schedule: (id: string, at: string) => post<Reel>(`${rid(id)}/schedule`, { at }),
};

/** Upload a file straight to Cloudinary (signed by the website). Reports progress 0-1. */
export async function uploadFile(file: File, kind: Media["kind"], onProgress?: (p: number) => void): Promise<Media> {
  const limits = { image: 10, video: 100, audio: 40 };
  if (file.size > limits[kind] * 1024 * 1024) throw new Error(`That file is over ${limits[kind]} MB. Try a smaller one.`);
  const { url, fields } = await api.signUpload(kind);
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("file", file);
  const data: any = await new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let d: any = {};
      try { d = JSON.parse(x.responseText); } catch { /* ignore */ }
      if (x.status >= 200 && x.status < 300) resolve(d);
      else reject(new Error(d?.error?.message ? `Upload failed: ${d.error.message}` : `Upload failed (${x.status})`));
    };
    x.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    x.send(form);
  });
  return { url: data.secure_url, public_id: data.public_id, kind, name: file.name.slice(0, 80) };
}

export const STATUS_TEXT: Record<Status, string> = {
  draft: "Draft", rendering: "Making video", ready: "Ready to post", queued: "Posting soon",
  scheduled: "Scheduled", posting: "Posting", posted: "Posted", rejected: "Rejected", failed: "Needs attention",
};

export function when(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    .format(new Date(iso));
}

export function day(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(new Date(iso));
}

export const FONT_CSS: Record<string, string> = {
  inter: "'Inter', sans-serif", montserrat: "'Montserrat', sans-serif", poppins: "'Poppins', sans-serif",
  bebas: "'Bebas Neue', sans-serif", anton: "'Anton', sans-serif", serif: "'DM Serif Display', serif",
  marker: "'Permanent Marker', cursive", playful: "'Luckiest Guy', cursive",
};
export const FONT_WEIGHT: Record<string, number> = { inter: 800, montserrat: 800, poppins: 700 };
