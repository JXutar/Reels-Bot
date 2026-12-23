// Reel Studio API (Cloudflare Worker). Serves the React website from ./dist and the /api routes below.
import type { Env, Reel, Script } from "./env";
import * as db from "./db";
import { clearCookie, engineOk, isLoggedIn, makeSessionCookie, passwordOk } from "./auth";
import { DEFAULT_PROFILE, PROFILES, buildCaption, looksLikeScript, scriptFromText, uniqueId, writeFromIdea,
  writerAvailable } from "./writer";
import { dispatchRender } from "./github";
import { deleteVideo } from "./cloudinary";
import { whoami } from "./instagram";
import { runScheduler } from "./scheduler";

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
const fail = (message: string, status = 400) => json({ error: message }, status);

const EDITABLE = ["draft", "ready", "failed", "rejected"];

function publicReel(r: Reel, env: Env) {
  const profile = PROFILES[r.profile];
  return { ...r, full_caption: profile ? buildCaption(r.script, profile) : r.script.caption, timezone: env.TIMEZONE };
}

async function body<T>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { return {} as T; }
}

function cleanScript(input: any, fallback: Script): Script {
  const scenes = Array.isArray(input?.scenes) ? input.scenes : fallback.scenes;
  const out: Script = {
    ...fallback,
    title: String(input?.title ?? fallback.title).slice(0, 80) || "Untitled",
    caption: String(input?.caption ?? fallback.caption).slice(0, 2000),
    hashtags: (Array.isArray(input?.hashtags) ? input.hashtags : fallback.hashtags)
      .map((h: unknown) => String(h).trim()).filter(Boolean).map((h: string) => (h.startsWith("#") ? h : `#${h}`)).slice(0, 10),
    scenes: scenes.slice(0, 25).map((s: any, i: number) => {
      const sc: any = { voice: String(s.voice || "").trim(), text: String(s.text || "").trim() };
      for (const k of ["visual", "image"]) if (s[k]) sc[k] = String(s[k]).trim();
      if (!sc.voice) sc.hold = Number(s.hold) > 0 ? Number(s.hold) : 3;
      if (Number(s.pause_after) > 0) sc.pause_after = Math.min(10, Number(s.pause_after));
      if (i === 0) sc.style = "hook";
      return sc;
    }).filter((s: any) => s.voice || s.text),
  };
  if (input?.character !== undefined) out.character = String(input.character);
  return out;
}

async function api(req: Request, env: Env, path: string): Promise<Response> {
  const method = req.method;

  // ---- engine (GitHub Actions render job) ----
  const eng = path.match(/^\/api\/engine\/reels\/([^/]+)(\/result)?$/);
  if (eng) {
    if (!engineOk(req, env)) return fail("bad engine secret", 401);
    const reel = await db.getReel(env, decodeURIComponent(eng[1]));
    if (!reel) return fail("not found", 404);
    if (!eng[2] && method === "GET") return json({ id: reel.id, profile: reel.profile, ...reel.script });
    if (eng[2] && method === "POST") {
      const b = await body<{ ok: boolean; video_url?: string; public_id?: string; error?: string }>(req);
      if (b.ok && b.video_url) await db.setStatus(env, reel.id, "ready", { video_url: b.video_url, public_id: b.public_id || null, error: null });
      else await db.setStatus(env, reel.id, "failed", { error: b.error || "Render failed" });
      return json({ ok: true });
    }
    return fail("bad request");
  }

  // ---- health: which settings the website can see (yes/no only, never values) ----
  if (path === "/api/health") {
    const names = ["STUDIO_PASSWORD", "SESSION_SECRET", "ENGINE_SECRET", "GITHUB_TOKEN", "GEMINI_API_KEY",
      "IG_USER_ID", "IG_ACCESS_TOKEN", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
    const e = env as unknown as Record<string, unknown>;
    const found: Record<string, boolean> = {};
    for (const n of names) found[n] = typeof e[n] === "string" && (e[n] as string).trim() !== "";
    return json({ ok: true, version: "health-1", found });
  }

  // ---- login ----
  if (path === "/api/login" && method === "POST") {
    const { password } = await body<{ password: string }>(req);
    if (!(env.STUDIO_PASSWORD || "").trim())
      return fail("The website can't see STUDIO_PASSWORD. Add it as a Secret on this Worker in Cloudflare.", 401);
    if (!passwordOk(env, password || "")) return fail("Wrong password", 401);
    return json({ ok: true }, 200, { "set-cookie": await makeSessionCookie(env) });
  }
  if (path === "/api/logout" && method === "POST") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  if (!(await isLoggedIn(req, env))) return fail("Please log in", 401);

  // ---- everything below needs login ----
  if (path === "/api/me") {
    return json({ ok: true, writer: writerAvailable(env) || null, timezone: env.TIMEZONE,
      profiles: Object.values(PROFILES).map((p) => ({ name: p.name, description: p.description })),
      default_profile: DEFAULT_PROFILE });
  }
  if (path === "/api/check" && method === "POST") {
    const out: Record<string, string> = {};
    try { const me: any = await whoami(env); out.instagram = `OK: @${me.username}`; } catch (e) { out.instagram = `${e}`; }
    out.writer = writerAvailable(env) || "not set up (add GEMINI_API_KEY)";
    out.github = env.GITHUB_TOKEN ? `token set for ${env.GITHUB_REPO}` : "GITHUB_TOKEN missing";
    return json(out);
  }

  if (path === "/api/reels" && method === "GET") {
    return json((await db.listReels(env)).map((r) => ({ id: r.id, title: r.title, profile: r.profile, status: r.status,
      scheduled_at: r.scheduled_at, updated_at: r.updated_at, created_at: r.created_at, scenes: r.script.scenes.length,
      error: r.error })));
  }

  if (path === "/api/reels/draft" && method === "POST") {
    const b = await body<{ mode?: string; profile?: string; seconds?: number; text?: string }>(req);
    const text = (b.text || "").trim();
    const profile = PROFILES[b.profile || ""] || PROFILES[DEFAULT_PROFILE];
    const scriptMode = b.mode === "script" || looksLikeScript(text);
    if (scriptMode && !text) return fail("Paste your script first.");
    let script: Script;
    try {
      script = scriptMode ? await scriptFromText(env, text, profile)
        : await writeFromIdea(env, text, profile, b.seconds ? Math.max(15, Math.min(90, Number(b.seconds))) : undefined);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e), 502);
    }
    const id = uniqueId(script.title, await db.reelIds(env), env.TIMEZONE);
    return json(publicReel(await db.insertReel(env, id, profile.name, script), env));
  }

  const m = path.match(/^\/api\/reels\/([^/]+)(?:\/([a-z-]+))?$/);
  if (!m) return fail("not found", 404);
  const reel = await db.getReel(env, decodeURIComponent(m[1]));
  if (!reel) return fail("Reel not found", 404);
  const action = m[2];

  if (!action && method === "GET") return json(publicReel(reel, env));

  if (!action && method === "PUT") {
    if (!EDITABLE.includes(reel.status)) return fail(`Can't edit a reel that is ${reel.status}.`, 409);
    const b = await body<{ script: any }>(req);
    const script = cleanScript(b.script, reel.script);
    if (!script.scenes.length) return fail("A reel needs at least one scene.");
    await db.updateScript(env, reel.id, script);
    // changing scenes means the video is out of date; caption-only edits keep it
    const scenesChanged = JSON.stringify(script.scenes) !== JSON.stringify(reel.script.scenes) ||
      (script.character || "") !== (reel.script.character || "");
    if (reel.status !== "draft" && scenesChanged) {
      await deleteVideo(env, reel.public_id);
      await db.setStatus(env, reel.id, "draft", { video_url: null, public_id: null, error: null });
    }
    return json(publicReel((await db.getReel(env, reel.id))!, env));
  }

  if (!action && method === "DELETE") {
    if (!["draft", "rejected", "failed"].includes(reel.status)) return fail("Only drafts, failed or rejected reels can be deleted.", 409);
    await deleteVideo(env, reel.public_id);
    await db.deleteReel(env, reel.id);
    return json({ ok: true });
  }

  if (method !== "POST") return fail("bad request");

  switch (action) {
    case "render": {
      if (!["draft", "failed", "ready", "rejected"].includes(reel.status)) return fail(`Can't render while ${reel.status}.`, 409);
      await deleteVideo(env, reel.public_id);
      await db.setStatus(env, reel.id, "rendering", { video_url: null, public_id: null, error: null, scheduled_at: null });
      try { await dispatchRender(env, reel.id); } catch (e) {
        await db.setStatus(env, reel.id, "failed", { error: e instanceof Error ? e.message : String(e) });
      }
      break;
    }
    case "post-now":
      if (!reel.video_url || !["ready", "scheduled", "failed"].includes(reel.status)) return fail("The video isn't ready yet.", 409);
      await db.setStatus(env, reel.id, "queued", { scheduled_at: null, error: null, container_id: null });
      break;
    case "schedule": {
      const { at } = await body<{ at: string }>(req);
      const when = Date.parse(at || "");
      if (!reel.video_url || !["ready", "scheduled", "failed"].includes(reel.status)) return fail("The video isn't ready yet.", 409);
      if (!when || when < Date.now() - 60_000) return fail("Pick a time in the future.");
      await db.setStatus(env, reel.id, "scheduled", { scheduled_at: new Date(when).toISOString(), error: null, container_id: null });
      break;
    }
    case "unschedule":
      if (!["scheduled", "queued"].includes(reel.status)) return fail("This reel isn't scheduled.", 409);
      await db.setStatus(env, reel.id, "ready", { scheduled_at: null });
      break;
    case "reject":
      if (["posted", "posting"].includes(reel.status)) return fail("Already posting or posted.", 409);
      await deleteVideo(env, reel.public_id);
      await db.setStatus(env, reel.id, "rejected", { video_url: null, public_id: null, scheduled_at: null });
      break;
    default:
      return fail("not found", 404);
  }
  return json(publicReel((await db.getReel(env, reel.id))!, env));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      await db.ensureSchema(env);
      return await api(req, env, url.pathname);
    } catch (e) {
      console.error(e);
      return fail(`Server error: ${e instanceof Error ? e.message : e}`, 500);
    }
  },
  async scheduled(_c: ScheduledController, env: Env): Promise<void> {
    await db.ensureSchema(env);
    const log = await runScheduler(env);
    if (log.length) console.log(log.join("\n"));
  },
} satisfies ExportedHandler<Env>;
