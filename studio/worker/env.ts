export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  TIMEZONE: string;
  STUDIO_PASSWORD: string;
  SESSION_SECRET: string;
  ENGINE_SECRET: string;
  GITHUB_TOKEN: string;
  GEMINI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  CLAUDE_MODEL?: string;
  IG_USER_ID: string;
  IG_ACCESS_TOKEN: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  // test hooks (local only): point external APIs at a mock server
  MOCK_BASE?: string;
}

export interface Scene {
  voice: string;
  text: string;
  visual?: string;
  image?: string;
  style?: string;
  hold?: number;
  pause_after?: number;
}

export interface Script {
  title: string;
  mode: "idea" | "script";
  scenes: Scene[];
  caption: string;
  hashtags: string[];
  character?: string;
  source_idea?: string;
}

export type Status =
  | "draft" | "rendering" | "ready" | "queued" | "scheduled" | "posting" | "posted" | "rejected" | "failed";

export interface Reel {
  id: string;
  profile: string;
  title: string;
  status: Status;
  script: Script;
  video_url: string | null;
  public_id: string | null;
  scheduled_at: string | null;
  container_id: string | null;
  media_id: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  status_at: string;
}
