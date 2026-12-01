// Runs every minute (Cron Trigger). Small steps per run so it stays within the free plan's limits.
import type { Env } from "./env";
import { byStatus, setStatus } from "./db";
import { containerStatus, createContainer, maybeRefreshToken, publish } from "./instagram";
import { buildCaption, PROFILES } from "./writer";
import { deleteVideo } from "./cloudinary";

const minutesSince = (iso: string) => (Date.now() - Date.parse(iso)) / 60000;

export async function runScheduler(env: Env) {
  const log: string[] = [];
  const now = new Date().toISOString();

  // 1. due reels -> create the Instagram container (Instagram starts downloading the video)
  const due = (await byStatus(env, ["queued", "scheduled"]))
    .filter((r) => r.status === "queued" || (r.scheduled_at && r.scheduled_at <= now))
    .slice(0, 3);
  for (const r of due) {
    const profile = PROFILES[r.profile] || Object.values(PROFILES)[0];
    try {
      if (!r.video_url) throw new Error("no video yet");
      const id = await createContainer(env, r.video_url, buildCaption(r.script, profile),
        profile.instagram.trial_reel ?? true, profile.instagram.graduation || "MANUAL");
      await setStatus(env, r.id, "posting", { container_id: id, error: null });
      log.push(`posting ${r.id}`);
    } catch (e) {
      await setStatus(env, r.id, "failed", { error: String(e instanceof Error ? e.message : e) });
      log.push(`failed ${r.id}: ${e}`);
    }
  }

  // 2. reels being processed by Instagram -> publish when ready
  for (const r of await byStatus(env, ["posting"])) {
    try {
      const st = await containerStatus(env, r.container_id!);
      if (st.code === "FINISHED") {
        const mediaId = await publish(env, r.container_id!);
        await setStatus(env, r.id, "posted", { media_id: mediaId, error: null });
        await deleteVideo(env, r.public_id);
        log.push(`posted ${r.id}`);
      } else if (st.code === "ERROR" || st.code === "EXPIRED") {
        await setStatus(env, r.id, "failed", { error: `Instagram couldn't process the video (${st.detail || st.code})` });
      } else if (minutesSince(r.status_at) > 30) {
        await setStatus(env, r.id, "failed", { error: "Instagram took too long to process the video" });
      }
    } catch (e) {
      await setStatus(env, r.id, "failed", { error: String(e instanceof Error ? e.message : e) });
    }
  }

  // 3. renders that never reported back
  for (const r of await byStatus(env, ["rendering"])) {
    if (minutesSince(r.status_at) > 45) {
      await setStatus(env, r.id, "failed", { error: "Rendering took too long. Check the 'Studio render' run on GitHub Actions." });
    }
  }

  // 4. keep the Instagram token alive (checked once per hour, renewed every ~20 days)
  if (new Date().getUTCMinutes() === 7) {
    try { await maybeRefreshToken(env); } catch (e) { log.push(`token refresh failed: ${e}`); }
  }
  return log;
}
