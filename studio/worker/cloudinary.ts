import type { Env } from "./env";

async function sha1hex(s: string) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Delete a temporary video from Cloudinary once it's posted or rejected (best effort). */
export async function deleteVideo(env: Env, publicId: string | null) {
  if (!publicId || !env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) return;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await sha1hex(`public_id=${publicId}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`);
  const body = new URLSearchParams({ public_id: publicId, timestamp: String(timestamp), signature,
    api_key: env.CLOUDINARY_API_KEY, resource_type: "video" });
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/cloudinary` : "https://api.cloudinary.com";
  try { await fetch(`${base}/v1_1/${env.CLOUDINARY_CLOUD_NAME}/video/destroy`, { method: "POST", body }); } catch { /* ignore */ }
}
