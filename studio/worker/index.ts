// Reel Studio API (Cloudflare Worker). Serves the React website from ./dist and the /api routes below.
import type { Env, Media, Reel, Script, User } from "./env";
import * as db from "./db";
import * as users from "./users";
import { engineOk, makeState, readState, setupCodeOk } from "./auth";
import { friendlyCode } from "./crypto";
import { DEFAULT_PROFILE, PROFILES, buildCaption, looksLikeScript, scriptFromText, uniqueId, writeFromIdea,
  writerAvailable } from "./writer";
import { dispatchRender } from "./github";
import { cloudinaryReady, deleteAsset, deleteVideo, downloadUrl, signUpload } from "./cloudinary";
import { authorizeUrl, exchangeCode, oauthReady, whoami } from "./instagram";
import { runScheduler } from "./scheduler";
import { FONTS, cleanMedia, cleanStyle, defaultStyle, fullStyle, scriptAssets, styleAssets } from "./style";

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
const fail = (message: string, status = 400) => json({ error: message }, status);
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

const EDITABLE = ["draft", "ready", "failed", "rejected"];

async function body<T>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { return {} as T; }
}

function publicReel(r: Reel, env: Env, user: User) {
  const profile = PROFILES[r.profile];
  const script = { ...r.script, style: fullStyle(r.script.style, user.style) };
  return { ...r, script, full_caption: profile ? buildCaption(r.script, profile) : r.script.caption,
    timezone: env.TIMEZONE, download_url: downloadUrl(r.video_url, r.title) };
}

function cleanScript(env: Env, user: User, input: any, fallback: Script): Script {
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
      const media = cleanMedia(env, user.id, s.media, ["image", "video"]);
      if (media) sc.media = media;
      if (!sc.voice) sc.hold = Number(s.hold) > 0 ? Math.min(15, Number(s.hold)) : 3;
      if (Number(s.pause_after) > 0) sc.pause_after = Math.min(10, Number(s.pause_after));
      if (i === 0) sc.style = "hook";
      return sc;
    }).filter((s: any) => s.voice || s.text || s.media),
    style: input?.style ? cleanStyle(env, user.id, input.style, fullStyle(fallback.style, user.style))
      : fullStyle(fallback.style, user.style),
  };
  if (input?.character !== undefined) out.character = String(input.character);
  return out;
}

/** Delete an uploaded file unless another reel or the user's defaults still use it. */
async function deleteIfUnused(env: Env, user: User, m: Media, exceptReel?: string) {
  if (styleAssets(user.style).some((x) => x.public_id === m.public_id)) return;
  const q = await env.DB.prepare(`SELECT COUNT(*) AS n FROM reels WHERE user_id = ? AND id != ? AND script LIKE ?`)
    .bind(user.id, exceptReel || "", `%${m.public_id}%`).first();
  if (Number(q?.n || 0) > 0) return;
  await deleteAsset(env, m.public_id, m.kind);
}

async function setupState(env: Env, user: User) {
  const ig = await users.igFor(env, user);
  const k = users.effectiveKeys(env, user);
  return { instagram: ig ? ig.username || "connected" : null, writer: !!(k.gemini || k.anthropic),
    pictures: !!(k.cf_account && k.cf_token) };
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname, method = req.method;

  // ---- engine (GitHub Actions render job) ----
  const eng = path.match(/^\/api\/engine\/reels\/([^/]+)(\/result)?$/);
  if (eng) {
    if (!engineOk(req, env)) return fail("bad engine secret", 401);
    const reel = await db.getReel(env, decodeURIComponent(eng[1]));
    if (!reel) return fail("not found", 404);
    const owner = reel.user_id != null ? await users.getUser(env, reel.user_id) : null;
    if (!eng[2] && method === "GET") {
      const style = fullStyle(reel.script.style, owner?.style || defaultStyle());
      const keys = owner ? users.effectiveKeys(env, owner) : { gemini: "", anthropic: "", cf_account: "", cf_token: "" };
      return json({ id: reel.id, profile: reel.profile, ...reel.script, style, keys, is_admin: !!owner?.is_admin });
    }
    if (eng[2] && method === "POST") {
      const b = await body<{ ok: boolean; video_url?: string; public_id?: string; error?: string }>(req);
      if (b.ok && b.video_url) {
        await db.setStatus(env, reel.id, "ready", { video_url: b.video_url, public_id: b.public_id || null, error: null,
          video_expires: db.expiryFrom() });
      } else await db.setStatus(env, reel.id, "failed", { error: b.error || "Render failed" });
      return json({ ok: true });
    }
    return fail("bad request");
  }

  // ---- public ----
  if (path === "/api/health") {
    const names = ["STUDIO_PASSWORD", "SESSION_SECRET", "ENGINE_SECRET", "GITHUB_TOKEN", "GEMINI_API_KEY",
      "IG_USER_ID", "IG_ACCESS_TOKEN", "IG_APP_ID", "IG_APP_SECRET", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY",
      "CLOUDINARY_API_SECRET"];
    const e = env as unknown as Record<string, unknown>;
    const found: Record<string, boolean> = {};
    for (const n of names) found[n] = typeof e[n] === "string" && (e[n] as string).trim() !== "";
    return json({ ok: true, version: "accounts-1", found });
  }
  if (path === "/api/status") {
    return json({ needs_setup: (await users.userCount(env)) === 0 });
  }
  if (path === "/api/setup" && method === "POST") {
    if ((await users.userCount(env)) > 0) return fail("The admin account already exists. Log in instead.", 409);
    const b = await body<{ code: string; username: string; password: string }>(req);
    if (!(env.STUDIO_PASSWORD || "").trim()) return fail("Add the STUDIO_PASSWORD secret to the Worker first (it's the setup code).", 400);
    if (!setupCodeOk(env, b.code || "")) return fail("That setup code doesn't match STUDIO_PASSWORD.", 401);
    const username = (b.username || "").trim();
    if (!users.validUsername(username)) return fail("Usernames are 2-30 letters, numbers, dots, dashes or underscores.");
    const problem = users.passwordProblem(b.password || "");
    if (problem) return fail(problem);
    const handle = PROFILES[DEFAULT_PROFILE]?.handle || "";
    const user = await users.createUser(env, username, b.password, true, defaultStyle(handle));
    await env.DB.prepare(`UPDATE reels SET user_id = ? WHERE user_id IS NULL`).bind(user.id).run(); // reels made before accounts
    return json({ ok: true }, 200, { "set-cookie": await users.sessionCookie(env, user) });
  }
  if (path === "/api/signup" && method === "POST") {
    const b = await body<{ code?: string; invite?: string; username: string; password: string }>(req);
    if (!(await users.joinCodeOk(env, b.code || b.invite || ""))) {
      return fail("That join link isn't working. Ask for the current link.", 400);
    }
    const username = (b.username || "").trim();
    if (!users.validUsername(username)) return fail("Usernames are 2-30 letters, numbers, dots, dashes or underscores.");
    if (await users.usernameTaken(env, username)) return fail("That username is taken. Try another.");
    const problem = users.passwordProblem(b.password || "");
    if (problem) return fail(problem);
    const user = await users.createUser(env, username, b.password, false);
    return json({ ok: true }, 200, { "set-cookie": await users.sessionCookie(env, user) });
  }
  if (path === "/api/login" && method === "POST") {
    const b = await body<{ username: string; password: string }>(req);
    const res = await users.login(env, b.username || "", b.password || "");
    if (!res.user) return fail(res.error || "Wrong username or password.", 401);
    return json({ ok: true }, 200, { "set-cookie": await users.sessionCookie(env, res.user) });
  }
  if (path === "/api/logout" && method === "POST") return json({ ok: true }, 200, { "set-cookie": users.clearCookie });

  // Instagram sends people back here after they approve the connection
  if (path === "/api/ig/callback" && method === "GET") {
    const uid = await readState(env, url.searchParams.get("state") || "");
    if (!uid) return redirect("/#/settings?ig_error=" + encodeURIComponent("The connection link expired. Try again."));
    const err = url.searchParams.get("error_description") || url.searchParams.get("error");
    if (err) return redirect("/#/settings?ig_error=" + encodeURIComponent(err));
    try {
      const link = await exchangeCode(env, url.searchParams.get("code") || "", `${url.origin}/api/ig/callback`);
      await users.saveIg(env, uid, link);
      return redirect("/#/settings?ig=connected");
    } catch (e) {
      return redirect("/#/settings?ig_error=" + encodeURIComponent(e instanceof Error ? e.message : String(e)));
    }
  }

  const user = await users.currentUser(req, env);
  if (!user) return fail("Please log in", 401);

  // ---- you ----
  if (path === "/api/me") {
    return json({ ok: true, user: { id: user.id, username: user.username, is_admin: user.is_admin },
      writer: writerAvailable(users.writerEnv(env, user)) || null, timezone: env.TIMEZONE,
      profiles: Object.values(PROFILES).map((p) => ({ name: p.name, description: p.description })),
      default_profile: DEFAULT_PROFILE, fonts: FONTS, setup: await setupState(env, user),
      ig_connect: oauthReady(env), uploads: cloudinaryReady(env), video_days: db.VIDEO_DAYS });
  }

  if (path === "/api/settings" && method === "GET") {
    const ig = await users.igFor(env, user);
    return json({
      keys: { gemini: users.mask(user.keys.gemini), cf_account: user.keys.cf_account || "", cf_token: users.mask(user.keys.cf_token) },
      fallback: user.is_admin ? { gemini: !!env.GEMINI_API_KEY } : null,
      instagram: ig ? { username: ig.username, user_id: ig.user_id, via: user.ig ? "connected" : "worker-secrets" } : null,
      style: user.style,
    });
  }
  if (path === "/api/settings/keys" && method === "PUT") {
    const b = await body<{ gemini?: string; cf_account?: string; cf_token?: string; clear?: string[] }>(req);
    const keys = { ...user.keys };
    for (const k of ["gemini", "cf_account", "cf_token"] as const) {
      const v = typeof b[k] === "string" ? b[k]!.trim().replace(/^Bearer\s+/i, "").replace(/^["']|["']$/g, "") : "";
      if (v) keys[k] = v.slice(0, 300);
    }
    for (const k of b.clear || []) if (k in keys) delete (keys as any)[k];
    await users.saveKeys(env, user.id, keys);
    return json({ ok: true });
  }
  if (path === "/api/settings/style" && method === "PUT") {
    const b = await body<{ style: any }>(req);
    const style = cleanStyle(env, user.id, b.style, user.style);
    const old = styleAssets(user.style);
    await users.saveStyle(env, user.id, style);
    const after = { ...user, style };
    for (const m of old) if (!styleAssets(style).some((x) => x.public_id === m.public_id)) await deleteIfUnused(env, after, m);
    return json({ ok: true, style });
  }
  if (path === "/api/settings/password" && method === "POST") {
    const b = await body<{ current: string; next: string }>(req);
    const check = await users.login(env, user.username, b.current || "");
    if (!check.user) return fail("Your current password isn't right.", 401);
    const problem = users.passwordProblem(b.next || "");
    if (problem) return fail(problem);
    await users.setPassword(env, user.id, b.next);
    const fresh = (await users.getUser(env, user.id))!;
    return json({ ok: true }, 200, { "set-cookie": await users.sessionCookie(env, fresh) });
  }

  // ---- Instagram ----
  if (path === "/api/ig/start" && method === "POST") {
    if (!oauthReady(env)) return fail("The Connect button isn't set up on this website. Paste a token instead.", 400);
    return json({ url: authorizeUrl(env, `${url.origin}/api/ig/callback`, await makeState(env, user.id)) });
  }
  if (path === "/api/ig/token" && method === "POST") {
    const b = await body<{ token: string; user_id?: string }>(req);
    const token = (b.token || "").trim().replace(/^Bearer\s+/i, "").replace(/^["']|["']$/g, "");
    if (token.length < 20) return fail("Paste the whole access token.");
    try {
      const me = await whoami(env, token, (b.user_id || "").trim() || undefined);
      await users.saveIg(env, user.id, { user_id: me.user_id, username: me.username, token, refreshed_at: new Date().toISOString() });
      return json({ ok: true, username: me.username });
    } catch (e) {
      return fail(`Instagram didn't accept that token: ${e instanceof Error ? e.message : e}`, 400);
    }
  }
  if (path === "/api/ig/disconnect" && method === "POST") {
    await users.saveIg(env, user.id, null);
    return json({ ok: true });
  }

  if (path === "/api/check" && method === "POST") {
    const out: Record<string, string> = {};
    const ig = await users.igFor(env, user);
    if (!ig) out.instagram = "Not connected. Go to Settings.";
    else {
      try { const me = await whoami(env, ig.token, ig.user_id); out.instagram = `OK: @${me.username}`; }
      catch (e) { out.instagram = `${e instanceof Error ? e.message : e}`; }
    }
    const k = users.effectiveKeys(env, user);
    if (k.anthropic) out.writer = "OK: Claude";
    else if (!k.gemini) out.writer = "No Gemini key yet. Add it in Settings.";
    else {
      const g = env.MOCK_BASE ? `${env.MOCK_BASE}/gemini` : "https://generativelanguage.googleapis.com/v1beta";
      const r = await fetch(`${g}/models?pageSize=1&key=${encodeURIComponent(k.gemini)}`).catch(() => null);
      out.writer = r?.ok ? "OK: Gemini" : `Gemini refused the key (${r?.status || "no answer"}). Check it in Settings.`;
    }
    if (!k.cf_account || !k.cf_token) out.pictures = user.is_admin ? "Using the GitHub secrets (if set)." : "No Cloudflare key yet: stock photos and your uploads only.";
    else {
      const c = env.MOCK_BASE ? `${env.MOCK_BASE}/cfapi` : "https://api.cloudflare.com/client/v4";
      const r = await fetch(`${c}/accounts/${encodeURIComponent(k.cf_account)}/ai/models/search?per_page=1`,
        { headers: { Authorization: `Bearer ${k.cf_token}` } }).catch(() => null);
      out.pictures = r?.ok ? "OK: Cloudflare AI pictures" : `Cloudflare refused the key (${r?.status || "no answer"}). Check the account ID and token.`;
    }
    out.storage = cloudinaryReady(env) ? "OK" : "Cloudinary secrets missing on the Worker (ask the admin).";
    if (user.is_admin) out.github = env.GITHUB_TOKEN ? `token set for ${env.GITHUB_REPO}` : "GITHUB_TOKEN missing";
    return json(out);
  }

  // ---- uploads (the browser sends files straight to Cloudinary with these signed fields) ----
  if (path === "/api/uploads/sign" && method === "POST") {
    if (!cloudinaryReady(env)) return fail("Uploads need the Cloudinary secrets on the Worker.", 400);
    const b = await body<{ kind: Media["kind"] }>(req);
    if (!["image", "video", "audio"].includes(b.kind)) return fail("bad kind");
    return json(await signUpload(env, user.id, b.kind));
  }
  if (path === "/api/uploads/discard" && method === "POST") {
    const b = await body<{ media: Media }>(req);
    const m = cleanMedia(env, user.id, b.media, ["image", "video", "audio"]);
    if (m) await deleteIfUnused(env, user, m);
    return json({ ok: true });
  }

  // ---- admin ----
  if (path.startsWith("/api/admin")) {
    if (!user.is_admin) return fail("Admins only.", 403);
    if (path === "/api/admin" && method === "GET") {
      const list = await users.listUsers(env);
      for (const x of list) if (x.is_admin && !x.instagram && env.IG_ACCESS_TOKEN) x.instagram = "(website IG secrets)";
      return json({ users: list, join: await users.joinLink(env) });
    }
    if (path === "/api/admin/join" && method === "POST") {
      const b = await body<{ open?: boolean; new_code?: boolean }>(req);
      return json(await users.setJoin(env, { open: b.open, newCode: !!b.new_code }));
    }
    const um = path.match(/^\/api\/admin\/users\/(\d+)(?:\/(reset))?$/);
    if (um) {
      const target = await users.getUser(env, Number(um[1]));
      if (!target) return fail("No such user.", 404);
      if (um[2] === "reset" && method === "POST") {
        const temp = friendlyCode(3).toLowerCase();
        await users.setPassword(env, target.id, temp);
        return json({ password: temp });
      }
      if (!um[2] && method === "DELETE") {
        if (target.id === user.id) return fail("You can't remove your own account.");
        for (const r of await db.listReels(env, target.id)) {
          await deleteVideo(env, r.public_id);
          for (const m of scriptAssets(r.script)) await deleteAsset(env, m.public_id, m.kind);
        }
        for (const m of styleAssets(target.style)) await deleteAsset(env, m.public_id, m.kind);
        await users.deleteUser(env, target.id);
        return json({ ok: true });
      }
    }
    return fail("not found", 404);
  }

  // ---- reels ----
  if (path === "/api/reels" && method === "GET") {
    return json((await db.listReels(env, user.id)).map((r) => ({ id: r.id, title: r.title, profile: r.profile, status: r.status,
      scheduled_at: r.scheduled_at, updated_at: r.updated_at, created_at: r.created_at, scenes: r.script.scenes.length,
      error: r.error, has_video: !!r.video_url })));
  }

  if (path === "/api/reels/draft" && method === "POST") {
    const b = await body<{ mode?: string; profile?: string; seconds?: number; text?: string }>(req);
    const text = (b.text || "").trim();
    const profile = PROFILES[b.profile || ""] || PROFILES[DEFAULT_PROFILE];
    const scriptMode = b.mode === "script" || looksLikeScript(text);
    if (scriptMode && !text) return fail("Paste your script first.");
    if (!scriptMode && !text) return fail("Type your idea first.");
    const wenv = users.writerEnv(env, user);
    let script: Script;
    try {
      script = scriptMode ? await scriptFromText(wenv, text, profile)
        : await writeFromIdea(wenv, text, profile, b.seconds ? Math.max(15, Math.min(90, Number(b.seconds))) : undefined);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e), 502);
    }
    script.style = structuredClone(user.style);
    const id = uniqueId(script.title, await db.reelIds(env), env.TIMEZONE);
    return json(publicReel(await db.insertReel(env, id, user.id, profile.name, script), env, user));
  }

  const m = path.match(/^\/api\/reels\/([^/]+)(?:\/([a-z-]+))?$/);
  if (!m) return fail("not found", 404);
  const reel = await db.getReel(env, decodeURIComponent(m[1]));
  if (!reel || reel.user_id !== user.id) return fail("Reel not found", 404);
  const action = m[2];

  if (!action && method === "GET") return json(publicReel(reel, env, user));

  if (!action && method === "PUT") {
    if (!EDITABLE.includes(reel.status)) return fail(`Can't edit a reel that is ${reel.status}.`, 409);
    const b = await body<{ script: any }>(req);
    const script = cleanScript(env, user, b.script, reel.script);
    if (!script.scenes.length) return fail("A reel needs at least one scene.");
    const before = scriptAssets({ ...reel.script, style: fullStyle(reel.script.style, user.style) });
    await db.updateScript(env, reel.id, script);
    const after = scriptAssets(script);
    for (const a of before) if (!after.some((x) => x.public_id === a.public_id)) await deleteIfUnused(env, user, a, reel.id);
    // changing scenes or the look means the video is out of date; caption-only edits keep it
    const oldStyle = JSON.stringify(fullStyle(reel.script.style, user.style));
    const changed = JSON.stringify(script.scenes) !== JSON.stringify(reel.script.scenes) ||
      (script.character || "") !== (reel.script.character || "") || JSON.stringify(script.style) !== oldStyle;
    if (reel.status !== "draft" && changed) {
      await deleteVideo(env, reel.public_id);
      await db.setStatus(env, reel.id, "draft", { video_url: null, public_id: null, video_expires: null, error: null });
    }
    return json(publicReel((await db.getReel(env, reel.id))!, env, user));
  }

  if (!action && method === "DELETE") {
    if (["rendering", "queued", "scheduled", "posting"].includes(reel.status)) {
      return fail("Unschedule it (or wait for it to finish) before deleting.", 409);
    }
    await deleteVideo(env, reel.public_id);
    await db.deleteReel(env, reel.id);
    for (const a of scriptAssets(reel.script)) await deleteIfUnused(env, user, a, reel.id);
    return json({ ok: true });
  }

  if (method !== "POST") return fail("bad request");

  switch (action) {
    case "render": {
      if (reel.status === "posted") return fail("This reel is already posted.", 409);
      if (!["draft", "failed", "ready", "rejected"].includes(reel.status)) return fail(`Can't render while ${reel.status}.`, 409);
      await deleteVideo(env, reel.public_id);
      await db.setStatus(env, reel.id, "rendering", { video_url: null, public_id: null, video_expires: null, error: null, scheduled_at: null });
      try { await dispatchRender(env, reel.id); } catch (e) {
        await db.setStatus(env, reel.id, "failed", { error: e instanceof Error ? e.message : String(e) });
      }
      break;
    }
    case "post-now":
      if (!reel.video_url || !["ready", "scheduled", "failed"].includes(reel.status)) return fail("The video isn't ready yet.", 409);
      if (!(await users.igFor(env, user))) return fail("Connect your Instagram on the Settings page first.", 409);
      await db.setStatus(env, reel.id, "queued", { scheduled_at: null, error: null, container_id: null });
      break;
    case "schedule": {
      const { at } = await body<{ at: string }>(req);
      const when = Date.parse(at || "");
      if (!reel.video_url || !["ready", "scheduled", "failed"].includes(reel.status)) return fail("The video isn't ready yet.", 409);
      if (!(await users.igFor(env, user))) return fail("Connect your Instagram on the Settings page first.", 409);
      if (!when || when < Date.now() - 60_000) return fail("Pick a time in the future.");
      if (reel.video_expires && when > Date.parse(reel.video_expires)) {
        return fail(`The video is only kept until ${reel.video_expires.slice(0, 10)}. Pick an earlier time.`);
      }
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
      await db.setStatus(env, reel.id, "rejected", { video_url: null, public_id: null, video_expires: null, scheduled_at: null });
      break;
    default:
      return fail("not found", 404);
  }
  return json(publicReel((await db.getReel(env, reel.id))!, env, user));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      await db.ensureSchema(env);
      return await api(req, env, url);
    } catch (e) {
      console.error(e);
      return fail(`Server error: ${e instanceof Error ? e.message : e}`, 500);
    }
  },
  async scheduled(c: ScheduledController, env: Env): Promise<void> {
    await db.ensureSchema(env);
    const log = await runScheduler(env, new Date(c.scheduledTime || Date.now()).getUTCMinutes());
    if (log.length) console.log(log.join("\n"));
  },
} satisfies ExportedHandler<Env>;
