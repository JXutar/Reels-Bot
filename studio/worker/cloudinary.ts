// Cloudinary: where finished videos and users' uploads live (free plan).
import type { Env, Media } from "./env";
import { sha1hex } from "./crypto";
import { userFolder } from "./style";

const base = (env: Env) => (env.MOCK_BASE ? `${env.MOCK_BASE}/cloudinary` : "https://api.cloudinary.com");
export const cloudinaryReady = (env: Env) => !!(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

async function sign(env: Env, params: Record<string, string>) {
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  return sha1hex(toSign + env.CLOUDINARY_API_SECRET);
}

const FORMATS: Record<Media["kind"], string> = {
  image: "jpg,jpeg,png,webp,heic,heif,gif",
  video: "mp4,mov,m4v,webm,mkv,3gp",
  audio: "mp3,m4a,aac,wav,ogg,oga,flac,opus",
};

/** Signed fields so the browser can upload straight to Cloudinary (files never pass through the Worker). */
export async function signUpload(env: Env, userId: number, kind: Media["kind"]) {
  const params: Record<string, string> = {
    timestamp: String(Math.floor(Date.now() / 1000)),
    folder: `${userFolder(userId)}/uploads`,
    allowed_formats: FORMATS[kind],
  };
  const signature = await sign(env, params);
  const resource = kind === "image" ? "image" : "video"; // Cloudinary keeps audio under "video"
  return {
    url: `${base(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${resource}/upload`,
    fields: { ...params, signature, api_key: env.CLOUDINARY_API_KEY! },
  };
}

/** Delete one file (best effort). */
export async function deleteAsset(env: Env, publicId: string | null | undefined, kind: Media["kind"] = "video") {
  if (!publicId || !cloudinaryReady(env)) return;
  const resource = kind === "image" ? "image" : "video";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await sign(env, { public_id: publicId, timestamp });
  const body = new URLSearchParams({ public_id: publicId, timestamp, signature, api_key: env.CLOUDINARY_API_KEY!,
    invalidate: "true" });
  try { await fetch(`${base(env)}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${resource}/destroy`, { method: "POST", body }); }
  catch { /* ignore */ }
}

export const deleteVideo = (env: Env, publicId: string | null) => deleteAsset(env, publicId, "video");

/** Same video, but the browser saves it as a file instead of playing it. */
export function downloadUrl(videoUrl: string | null, title: string) {
  if (!videoUrl || !videoUrl.includes("/upload/")) return videoUrl;
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "reel";
  return videoUrl.replace("/upload/", `/upload/fl_attachment:${name}/`);
}
