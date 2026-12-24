export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  TIMEZONE: string;
  /** Setup code for creating the first (admin) account. */
  STUDIO_PASSWORD: string;
  /** Signs logins and encrypts everyone's saved keys. Changing it logs everyone out and wipes saved keys. */
  SESSION_SECRET: string;
  ENGINE_SECRET: string;
  GITHUB_TOKEN: string;
  // the admin's own keys (other users bring theirs on the Settings page)
  GEMINI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  CLAUDE_MODEL?: string;
  IG_USER_ID?: string;
  IG_ACCESS_TOKEN?: string;
  // optional: the "Connect Instagram" button (Instagram app ID + secret from the Meta dashboard)
  IG_APP_ID?: string;
  IG_APP_SECRET?: string;
  // shared video/upload storage
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  // test hooks (local only): point external APIs at a mock server
  MOCK_BASE?: string;
}

/** A file uploaded to Cloudinary (a picture or clip for a scene, a logo, a music track). */
export interface Media {
  url: string;
  public_id: string;
  kind: "image" | "video" | "audio";
  name?: string;
}

export interface Scene {
  voice: string;
  text: string;
  visual?: string;
  image?: string;
  style?: string;
  hold?: number;
  pause_after?: number;
  media?: Media;
}

export interface CaptionStyle {
  font: string;                 // key from FONTS
  size: "S" | "M" | "L";
  color: string;                // subtitle colour
  highlight: string;            // colour of the word being spoken
  position: "under" | "over" | "bottom";
  uppercase: boolean;
}

export interface BrandStyle {
  handle: string;               // shown small at the bottom; empty = none
  logo: Media | null;           // small watermark, top right
  end_card: string;             // silent text card added at the end; empty = none
  bg: string;                   // background colour (scenes without a picture)
  accent: string;               // colour for *starred* words in headlines
  art_style: string;            // added to every AI picture prompt; empty = the profile's style
}

export interface MusicStyle { track: Media | null; volume: number /* 0-100 */ }

export interface ReelStyle { caption: CaptionStyle; music: MusicStyle; brand: BrandStyle }

export interface Script {
  title: string;
  mode: "idea" | "script";
  scenes: Scene[];
  caption: string;
  hashtags: string[];
  character?: string;
  source_idea?: string;
  style?: ReelStyle;
}

export type Status =
  | "draft" | "rendering" | "ready" | "queued" | "scheduled" | "posting" | "posted" | "rejected" | "failed";

export interface Reel {
  id: string;
  user_id: number | null;
  profile: string;
  title: string;
  status: Status;
  script: Script;
  video_url: string | null;
  public_id: string | null;
  video_expires: string | null;
  scheduled_at: string | null;
  container_id: string | null;
  media_id: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  status_at: string;
}

/** What a user keeps privately (stored encrypted). */
export interface UserKeys {
  gemini?: string;
  cf_account?: string;
  cf_token?: string;
}

export interface IgLink {
  user_id: string;
  username: string;
  token: string;
  refreshed_at: string;         // when the token was issued or last renewed
}

export interface User {
  id: number;
  username: string;
  is_admin: boolean;
  created_at: string;
  keys: UserKeys;
  ig: IgLink | null;
  style: ReelStyle;
  session_gen: number;
}
