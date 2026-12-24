// Runs every minute (Cron Trigger). Small steps per run so it stays within the free plan's limits.
import type { Env, IgLink, User } from "./env";
import { byStatus, expiryFrom, setFields, setSetting, setStatus, videosToExpire } from "./db";
import { containerStatus, createContainer, publish, refreshIfDue } from "./instagram";
import { buildCaption, PROFILES } from "./writer";
import { deleteVideo } from "./cloudinary";
import { getUser, igFor, saveIg, usersWithInstagram } from "./users";

const minutesSince = (iso: string) => (Date.now() - Date.parse(iso)) / 60000;

export async function runScheduler(env: Env, minute = new Date().getUTCMinutes()) {
  const log: string[] = [];
  const now = new Date().toISOString();
  const users = new Map<number, User | null>();
  const userOf = async (id: number | null) => {
    if (id == null) return null;
    if (!users.has(id)) users.set(id, await getUser(env, id));
    return users.get(id)!;
  };
  const igOf = async (id: number | null): Promise<IgLink | null> => {
    if (id == null) { // made before accounts existed and no admin yet: the Worker's own Instagram secrets
      return env.IG_ACCESS_TOKEN && env.IG_USER_ID
        ? { user_id: env.IG_USER_ID, username: "", token: env.IG_ACCESS_TOKEN, refreshed_at: "" } : null;
    }
    const u = await userOf(id);
    return u ? igFor(env, u) : null;
  };

  // 1. due reels -> create the Instagram container (Instagram starts downloading the video)
  const due = (await byStatus(env, ["queued", "scheduled"]))
    .filter((r) => r.status === "queued" || (r.scheduled_at && r.scheduled_at <= now))
    .slice(0, 3);
  for (const r of due) {
    const profile = PROFILES[r.profile] || Object.values(PROFILES)[0];
    try {
      if (!r.video_url) throw new Error("no video yet");
      const ig = await igOf(r.user_id);
      if (!ig) throw new Error("Connect your Instagram on the Settings page first.");
      const id = await createContainer(env, ig, r.video_url, buildCaption(r.script, profile),
        profile.instagram.trial_reel ?? true, profile.instagram.graduation || "MANUAL");
      await setStatus(env, r.id, "posting", { container_id: id, error: null });
      log.push(`posting ${r.id}`);
    } catch (e) {
      await setStatus(env, r.id, "failed", { error: String(e instanceof Error ? e.message : e) });
      log.push(`failed ${r.id}: ${e}`);
    }
  }

  // 2. reels being processed by Instagram -> publish when ready (the video is kept for downloading)
  for (const r of await byStatus(env, ["posting"])) {
    try {
      const ig = await igOf(r.user_id);
      if (!ig) throw new Error("Instagram was disconnected while posting.");
      const st = await containerStatus(env, ig, r.container_id!);
      if (st.code === "FINISHED") {
        const mediaId = await publish(env, ig, r.container_id!);
        await setStatus(env, r.id, "posted", { media_id: mediaId, error: null });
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

  // 4. once an hour: keep Instagram tokens alive (renewed every ~20 days)
  if (minute === 7) {
    for (const u of await usersWithInstagram(env)) {
      try {
        const fresh = await refreshIfDue(env, u.ig!);
        if (fresh) { await saveIg(env, u.id, fresh); log.push(`renewed Instagram token for ${u.username}`); }
      } catch (e) { log.push(`token refresh failed for ${u.username}: ${e}`); }
    }
    // the admin's token from the Worker secrets (before they connected on the Settings page)
    const admin = await env.DB.prepare(`SELECT id FROM users WHERE is_admin = 1 AND ig IS NULL ORDER BY id LIMIT 1`).first();
    if (admin && env.IG_ACCESS_TOKEN && env.IG_USER_ID) {
      const u = (await userOf(Number(admin.id)))!;
      const ig = (await igFor(env, u))!;
      try {
        const fresh = await refreshIfDue(env, ig);
        if (fresh) {
          await setSetting(env, "ig_token", fresh.token);
          await setSetting(env, "ig_token_refreshed_at", fresh.refreshed_at);
          log.push("renewed the admin's Instagram token");
        }
      } catch (e) { log.push(`admin token refresh failed: ${e}`); }
    }
  }

  // 5. once an hour: delete finished videos after 30 days (keeps the free storage from filling up)
  if (minute === 17) {
    for (const r of await videosToExpire(env, 20)) {
      if (!r.video_expires) { // made before videos were kept: start its 30 days now
        await setFields(env, r.id, { video_expires: expiryFrom() });
        continue;
      }
      await deleteVideo(env, r.public_id);
      const fields = { video_url: null, public_id: null, video_expires: null };
      if (r.status === "ready" || r.status === "failed") await setStatus(env, r.id, "draft", { ...fields, error: null });
      else await setFields(env, r.id, fields);
      log.push(`video expired for ${r.id}`);
    }
  }
  return log;
}
