// Script writing for Reel Studio. Same behaviour as the Telegram bot's bot/writer.py:
//   idea mode   -> the AI writes the whole script (Gemini free tier, or Claude if ANTHROPIC_API_KEY is set)
//   script mode -> your pasted SCENE / VO: / Text: / Visual: / PAUSE script is kept word for word;
//                  the AI only adds title, caption, hashtags and picture descriptions.
import type { Env, Scene, Script } from "./env";
import profilesData from "./profiles.json";

export interface Profile {
  name: string;
  aliases: string[];
  description: string;
  rules: string[];
  banned_phrases: string[] | null;
  caption: { footer?: string; default_hashtags?: string[] };
  instagram: { trial_reel?: boolean; graduation?: string };
  handle?: string;
}
export const PROFILES = (profilesData as { profiles: Record<string, Profile> }).profiles;
export const DEFAULT_PROFILE = (profilesData as { default_profile: string }).default_profile;

const GEMINI = "https://generativelanguage.googleapis.com/v1beta";

const DEFAULT_BANNED = [
  "follow for", "follow to", "follow along", "follow and", "follow if", "follow me", "follow us",
  "give it a follow", "give me a follow", "hit follow", "hit the follow", "tap follow",
  "like and subscribe", "subscribe", "smash that", "comment below", "share this with",
  "policies differ", "different policies", "every policy is different", "each policy is different",
  "policies handle", "policy handles", "check your policy", "check your own policy", "your policy wording",
  "policy wording", "read your policy", "read the fine print", "speak to your agent", "talk to your agent",
];

// ------------------------------------------------------------------ helpers
export function writerAvailable(env: Env): string {
  if (env.ANTHROPIC_API_KEY) return "Claude";
  if (env.GEMINI_API_KEY) return "Gemini";
  return "";
}

export function slugify(text: string, n = 40) {
  const s = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, n).replace(/-+$/, "") || "reel";
}

export function uniqueId(title: string, existing: Set<string>, tz: string) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date());
  const base = `${d}-${slugify(title)}`;
  let id = base, n = 2;
  while (existing.has(id)) id = `${base}-${n++}`;
  return id;
}

export function bannedList(profile: Profile): string[] {
  const list = profile.banned_phrases == null ? DEFAULT_BANNED : profile.banned_phrases;
  return list.map((p) => p.toLowerCase());
}

export function findBanned(text: string, banned: string[]) {
  const low = (text || "").toLowerCase();
  return banned.filter((p) => low.includes(p));
}

export function scrubText(text: string, banned: string[]) {
  if (!text) return text;
  const parts = text.split(/(?<=[.!?])\s+|\n/);
  const kept = parts.filter((p) => p.trim() && !findBanned(p, banned).length);
  return kept.join(text.includes("\n") ? "\n" : " ").trim();
}

export function scrubScript(script: Script, banned: string[]): Script {
  const scenes: Scene[] = [];
  for (const sc of script.scenes) {
    const voice = scrubText(sc.voice || "", banned);
    const text = scrubText(sc.text || "", banned);
    if (sc.voice && !voice) continue;
    if (!voice && !text) continue;
    scenes.push({ ...sc, voice, text: text || voice.slice(0, 80) });
  }
  if (scenes.length > 1 && scenes[scenes.length - 1].style === "cta") delete scenes[scenes.length - 1].style;
  return { ...script, scenes, caption: scrubText(script.caption || "", banned) };
}

// ------------------------------------------------------------------ script mode
const SCENE_RE = /^\s*(?:\*\*)?\s*scene\s*\d*\b.*$/i;
const FIELD_RE = /^\s*(?:[-*]\s*)?(vo|voice|voiceover|voice-over|narration|text|on-screen text|onscreen|visual|visuals|image|shot)\s*:\s*(.*)$/i;
const PAUSE_RE = /^\s*\[?pause\b(?:\s*(\d+(?:\.\d+)?)\s*s?)?\]?.*$/i;

export function looksLikeScript(text: string) {
  const scenes = (text.match(/^\s*(?:\*\*)?\s*scene\s*\d/gim) || []).length;
  const vos = (text.match(/^\s*(?:[-*]\s*)?(?:vo|voice|voiceover)\s*:/gim) || []).length;
  return scenes >= 2 || vos >= 3;
}

function cleanLine(v: string) {
  v = v.trim().replace(/^\*+|\*+$/g, "").trim();
  if (v.length >= 2 && `"“'`.includes(v[0]) && `"”'`.includes(v[v.length - 1])) v = v.slice(1, -1).trim();
  return v;
}

export function parseScriptText(text: string): { titleHint: string; scenes: Scene[] } {
  type Raw = { voice: string; text: string; visual: string; pause_after?: number };
  const lines = text.replace(/\r/g, "").split("\n");
  const hasHeaders = lines.some((l) => l.trim() && SCENE_RE.test(l.trim()));
  let titleHint = "";
  const scenes: Raw[] = [];
  let cur: Raw | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (SCENE_RE.test(line)) { cur = { voice: "", text: "", visual: "" }; scenes.push(cur); continue; }
    const pm = line.match(PAUSE_RE);
    if (pm && /^\[?pause/i.test(line)) {
      const target = cur ?? scenes[scenes.length - 1];
      if (target) target.pause_after = Math.round(((target.pause_after || 0) + Number(pm[1] || 1.2)) * 100) / 100;
      continue;
    }
    const fm = line.match(FIELD_RE);
    if (fm) {
      const key = fm[1].toLowerCase();
      let val = cleanLine(fm[2]);
      if (!cur && hasHeaders) continue; // "Voice: calm..." directions above SCENE 1
      if (!cur) { cur = { voice: "", text: "", visual: "" }; scenes.push(cur); }
      if (["vo", "voice", "voiceover", "voice-over", "narration"].includes(key)) {
        if (!hasHeaders && cur.voice) { cur = { voice: "", text: "", visual: "" }; scenes.push(cur); }
        if (["none", "no vo", "silent", "-", "n/a", ""].includes(val.toLowerCase().replace(/[()[\]. ]/g, " ").trim())) val = "";
        cur.voice = `${cur.voice} ${val}`.trim();
      } else if (["text", "on-screen text", "onscreen"].includes(key)) {
        cur.text = `${cur.text} ${val}`.trim();
      } else {
        cur.visual = `${cur.visual} ${val}`.trim();
      }
      continue;
    }
    if (!cur && !titleHint && !/^(length|voice|music|format|duration|style)\b/i.test(line)) {
      titleHint = line.replace(/\s*[-–—]\s*video script\s*$/i, "").replace(/^[#*\s/]+|[#*\s]+$/g, "")
        .replace(/^(idea|script)\s+/i, "");
    }
  }
  const out: Scene[] = [];
  for (const sc of scenes) {
    if (!sc.voice && !sc.text) continue;
    const scene: Scene = { voice: sc.voice, text: sc.text || sc.voice.slice(0, 80) };
    if (sc.visual) scene.visual = sc.visual;
    if (!sc.voice) scene.hold = 3;
    if (sc.pause_after) scene.pause_after = sc.pause_after;
    out.push(scene);
  }
  if (out.length) out[0].style = "hook";
  return { titleHint, scenes: out };
}

// ------------------------------------------------------------------ prompts
function lengthSpec(seconds?: number): [string, string] {
  const s = seconds || 40;
  const lo = Math.max(3, Math.round(s / 7)), hi = Math.max(5, Math.round(s / 4.5));
  return [`${lo}-${Math.min(hi, 20)}`, `about ${s} seconds`];
}

function ideaPrompt(idea: string, profile: Profile, seconds?: number) {
  const rules = profile.rules.map((r) => `- ${r}`).join("\n") || "- (none)";
  const [n, length] = lengthSpec(seconds);
  const banned = bannedList(profile).slice(0, 20).map((b) => `"${b}"`).join(", ");
  return `You write scripts for short vertical videos (Instagram Reels).

CHANNEL: ${profile.description}
CHANNEL RULES:
${rules}

IDEA FROM THE CREATOR: ${idea.trim() || "Choose a fresh, specific topic that fits this channel."}

Write ONE reel script as JSON with exactly these keys:
- "title": short title (max 60 chars)
- "scenes": ${n} objects, each with:
    - "voice": what the narrator says (natural spoken English, 1-3 sentences)
    - "text": a short on-screen headline for the scene (max 8 words); wrap 1-2 key words in *asterisks*
    - "visual": a vivid one-sentence description of a picture that illustrates this scene
      (for an AI image generator: subject, setting, mood; no logos, no real brands, no real people).
      The picture must contain NO text, words, numbers, signs or labels: show the idea with objects,
      people and scenery only (the headline carries any words or numbers)
    - "image": 1-3 word stock-photo search for the same idea (e.g. "hospital bed")
  The first scene must hook the viewer in the first 2 seconds. The last scene must land the ending
  (a twist, punchline or a clear takeaway). Total narration: ${length} when read aloud.
- "caption": Instagram caption, 2-4 short lines, may use 1-2 emojis
- "hashtags": 3-5 relevant hashtags

NEVER include any call to action (no "follow", "like", "subscribe", "comment", "share").
NEVER tell viewers to check their policy, read the fine print, or say policies differ.
Avoid these phrases entirely: ${banned}

Return ONLY the JSON object, no explanations.`;
}

function enrichPrompt(titleHint: string, scenes: Scene[], profile: Profile) {
  const list = scenes.map((s, i) => ({ n: i + 1, voice: s.voice, text: s.text, visual: s.visual || "" }));
  return `You help publish a finished short-video script on Instagram Reels. Do NOT change any voice or text.

CHANNEL: ${profile.description}
WORKING TITLE: ${titleHint || "(none)"}
SCENES: ${JSON.stringify(list)}

Return JSON with:
- "title": short title (max 60 chars)
- "caption": Instagram caption, 2-4 short lines, may use 1-2 emojis. No calls to action, no "check your policy".
- "hashtags": 3-5 relevant hashtags
- "character": if a recurring person appears (e.g. a named character), a short fixed visual description
  of them (age, gender, hair, clothing) to keep them consistent; otherwise ""
- "prompts": a list with one entry per scene, in order: a standalone one-sentence image description for an
  AI image generator, based on that scene's "visual" (or its voice if visual is empty). If the recurring
  character appears, describe them using the "character" description instead of their name.
  No logos, no real brands, no real people. The picture must contain NO text, words, numbers, signs or labels:
  turn things like "a counter showing 28,000" into a visual idea without readable writing.
- "images": a list with one 1-3 word stock-photo search per scene, in order.

Return ONLY the JSON object.`;
}

function extractJson(text: string): any {
  const t = text.trim().replace(/^```(?:json)?|```$/gm, "").trim();
  return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
}

// ------------------------------------------------------------------ AI providers
async function fetchWithTimeout(url: string, init: RequestInit, ms: number) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(timer); }
}

async function claude(env: Env, prompt: string) {
  const r = await fetchWithTimeout(`${env.MOCK_BASE || "https://api.anthropic.com"}/v1/messages`, {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.CLAUDE_MODEL || "claude-sonnet-5-5", max_tokens: 4000,
      messages: [{ role: "user", content: prompt }] }),
  }, 120_000);
  const data: any = await r.json();
  if (!r.ok) throw new Error(`Claude API error: ${JSON.stringify(data.error || data)}`);
  return (data.content || []).map((b: any) => b.text || "").join("");
}

const version = (n: string) => Number((n.match(/\d+(?:\.\d+)?/) || ["0"])[0]);

async function geminiModels(env: Env): Promise<string[]> {
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/gemini` : GEMINI;
  let names: string[] = [];
  try {
    const r = await fetchWithTimeout(`${base}/models?key=${env.GEMINI_API_KEY}&pageSize=200`, {}, 20_000);
    const data: any = await r.json();
    names = (data.models || []).filter((m: any) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m: any) => String(m.name).split("/").pop()!);
  } catch { /* fall through to defaults */ }
  const bad = ["image", "tts", "live", "audio", "embedding", "thinking", "exp", "preview", "vision", "8b"];
  const flash = names.filter((n) => n.includes("flash") && !bad.some((b) => n.includes(b)));
  const alias = flash.filter((n) => n.endsWith("-latest") && !n.includes("lite"));
  const full = flash.filter((n) => !n.includes("lite") && !alias.includes(n)).sort((a, b) => version(b) - version(a));
  const lite = flash.filter((n) => n.includes("lite")).sort((a, b) => version(b) - version(a));
  const ordered = [...alias, ...full, ...lite];
  return ordered.length ? ordered : ["gemini-flash-latest", "gemini-2.0-flash"];
}

function thinkingConfig(model: string) {
  const v = version(model);
  if (v >= 3) return { thinkingLevel: "low" };
  if (v >= 2.5) return { thinkingBudget: 0 };
  return null;
}

async function gemini(env: Env, prompt: string) {
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/gemini` : GEMINI;
  const models = await geminiModels(env);
  const lite = models.filter((m) => m.includes("lite"));
  const order = [...models.slice(0, 1), ...lite.slice(0, 1), ...models.slice(1).filter((m) => m !== lite[0])];
  const errors: string[] = [];
  for (const model of order.slice(0, 4)) {
    let thinking = thinkingConfig(model);
    for (let attempt = 0; attempt < 2; attempt++) {
      const config: any = { responseMimeType: "application/json", temperature: 0.9 };
      if (thinking) config.thinkingConfig = thinking;
      let r: Response;
      try {
        r = await fetchWithTimeout(`${base}/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: config }),
        }, 60_000);
      } catch (e) { errors.push(`${model}: timeout`); break; }
      const raw = await r.text();
      if (r.status === 400 && thinking && raw.toLowerCase().includes("thinking")) { thinking = null; continue; }
      if (!r.ok) { errors.push(`${model}: ${r.status}`); break; }
      const data = JSON.parse(raw);
      const parts = data.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p: any) => !p.thought).map((p: any) => p.text || "").join("");
      if (text) return text;
      errors.push(`${model}: empty answer`);
      break;
    }
  }
  throw new Error(`Gemini didn't answer (${errors.join(" | ")}). Try again in a minute.`);
}

export async function ask(env: Env, prompt: string) {
  const p = writerAvailable(env);
  if (!p) throw new Error("No AI writer set up. Add your free Gemini key on the Settings page.");
  return p === "Claude" ? claude(env, prompt) : gemini(env, prompt);
}

// ------------------------------------------------------------------ entry points
export async function writeFromIdea(env: Env, idea: string, profile: Profile, seconds?: number): Promise<Script> {
  const banned = bannedList(profile);
  let prompt = ideaPrompt(idea, profile, seconds);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const data = extractJson(await ask(env, prompt));
      const scenes: Scene[] = (data.scenes || []).slice(0, 20).map((sc: any) => {
        const s: Scene = { voice: String(sc.voice || "").trim(), text: String(sc.text || sc.voice || "").slice(0, 120) };
        if (sc.visual) s.visual = String(sc.visual).slice(0, 400);
        if (sc.image) s.image = String(sc.image).slice(0, 40);
        return s;
      }).filter((s: Scene) => s.voice);
      if (!scenes.length) throw new Error("no scenes");
      scenes[0].style = "hook";
      let script: Script = { title: String(data.title || idea).slice(0, 80), mode: "idea", scenes,
        caption: String(data.caption || ""), hashtags: (data.hashtags || []).slice(0, 6), source_idea: idea.trim() };
      const hits = findBanned(scenes.map((s) => `${s.voice} ${s.text}`).join(" ") + " " + script.caption, banned);
      if (hits.length && attempt < 2) {
        prompt += `\n\nYour previous answer used forbidden phrases (${[...new Set(hits)].join(", ")}). Rewrite without them.`;
        continue;
      }
      script = scrubScript(script, banned);
      if (!script.scenes.length) throw new Error("no usable scenes");
      return script;
    } catch (e) {
      lastErr = e;
      if (e instanceof Error && e.message.startsWith("Gemini didn't answer")) throw e;
      prompt += "\n\nYour previous answer was not valid JSON with the required keys. Try again.";
    }
  }
  throw new Error(`The AI's script wasn't usable: ${lastErr}`);
}

export async function scriptFromText(env: Env, text: string, profile: Profile): Promise<Script> {
  const parsed = parseScriptText(text);
  if (!parsed.scenes.length) throw new Error("I couldn't find any scenes. Use lines like 'SCENE 1', 'VO: ...', 'Text: ...'.");
  const scenes = parsed.scenes;
  let meta: any = {};
  if (writerAvailable(env)) {
    try { meta = extractJson(await ask(env, enrichPrompt(parsed.titleHint, scenes, profile))); } catch { meta = {}; }
  }
  const prompts: unknown[] = Array.isArray(meta.prompts) ? meta.prompts : [];
  const images: unknown[] = Array.isArray(meta.images) ? meta.images : [];
  scenes.forEach((sc, i) => {
    if (!sc.voice) return; // silent text cards (e.g. an end card) keep no picture
    if (typeof prompts[i] === "string" && (prompts[i] as string).trim()) sc.visual = (prompts[i] as string).trim().slice(0, 400);
    else if (!sc.visual) sc.visual = sc.voice;
    if (typeof images[i] === "string" && (images[i] as string).trim()) sc.image = (images[i] as string).trim().slice(0, 40);
  });
  const title = String(meta.title || parsed.titleHint || scenes[0].text || "Untitled").slice(0, 80);
  const script: Script = { title, mode: "script", scenes,
    caption: scrubText(String(meta.caption || scenes[0].voice || title), bannedList(profile)),
    hashtags: (Array.isArray(meta.hashtags) ? meta.hashtags : []).filter((h: unknown) => typeof h === "string").slice(0, 6) };
  if (meta.character) script.character = String(meta.character);
  return script;
}

export function buildCaption(script: Script, profile: Profile) {
  const tags: string[] = [];
  for (const t of [...(script.hashtags || []), ...(profile.caption.default_hashtags || [])]) {
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  }
  return [script.caption.trim(), (profile.caption.footer || "").trim(), tags.slice(0, 8).join(" ")]
    .filter(Boolean).join("\n\n");
}
