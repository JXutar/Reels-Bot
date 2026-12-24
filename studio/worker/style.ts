// Reel look: caption, music and branding. Each user has defaults; each reel gets its own copy to tweak.
import type { BrandStyle, CaptionStyle, Env, Media, ReelStyle, Script } from "./env";

/** Caption fonts the renderer has (content/assets/fonts). key -> label. */
export const FONTS: Record<string, string> = {
  inter: "Inter",
  montserrat: "Montserrat",
  poppins: "Poppins",
  bebas: "Bebas Neue",
  anton: "Anton",
  serif: "DM Serif Display",
  marker: "Permanent Marker",
  playful: "Luckiest Guy",
};

export function defaultStyle(handle = ""): ReelStyle {
  return {
    caption: { font: "inter", size: "M", color: "#FFFFFF", highlight: "#F5B942", position: "under", uppercase: true },
    music: { track: null, volume: 30 },
    brand: { handle, logo: null, end_card: "", bg: "#0F2A44", accent: "#F5B942", art_style: "" },
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const color = (v: unknown, fb: string) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toUpperCase() : fb);
const text = (v: unknown, max: number, fb = "") => (typeof v === "string" ? v.trim().slice(0, max) : fb);

/** Files must be in this user's own Cloudinary folder (so nobody can point at someone else's uploads). */
export function userFolder(userId: number) { return `reels-bot/u${userId}`; }

export function cleanMedia(env: Env, userId: number, v: any, kinds: Media["kind"][]): Media | null {
  if (!v || typeof v !== "object") return null;
  const url = String(v.url || ""), pid = String(v.public_id || ""), kind = v.kind as Media["kind"];
  if (!kinds.includes(kind)) return null;
  if (!pid.startsWith(`${userFolder(userId)}/`)) return null;
  const cloud = env.CLOUDINARY_CLOUD_NAME || "";
  const okHost = url.startsWith(`https://res.cloudinary.com/${cloud}/`) || (!!env.MOCK_BASE && url.startsWith(env.MOCK_BASE));
  if (!okHost) return null;
  const m: Media = { url, public_id: pid, kind };
  if (v.name) m.name = text(v.name, 80);
  return m;
}

export function cleanStyle(env: Env, userId: number, input: any, base: ReelStyle): ReelStyle {
  const c = input?.caption || {}, b = input?.brand || {}, m = input?.music || {};
  const caption: CaptionStyle = {
    font: FONTS[c.font] ? c.font : base.caption.font,
    size: ["S", "M", "L"].includes(c.size) ? c.size : base.caption.size,
    color: color(c.color, base.caption.color),
    highlight: color(c.highlight, base.caption.highlight),
    position: ["under", "over", "bottom"].includes(c.position) ? c.position : base.caption.position,
    uppercase: typeof c.uppercase === "boolean" ? c.uppercase : base.caption.uppercase,
  };
  const brand: BrandStyle = {
    handle: "handle" in b ? text(b.handle, 40) : base.brand.handle,
    logo: "logo" in b ? cleanMedia(env, userId, b.logo, ["image"]) : base.brand.logo,
    end_card: "end_card" in b ? text(b.end_card, 120) : base.brand.end_card,
    bg: color(b.bg, base.brand.bg),
    accent: color(b.accent, base.brand.accent),
    art_style: "art_style" in b ? text(b.art_style, 300) : base.brand.art_style,
  };
  const vol = Number(m.volume);
  return {
    caption,
    brand,
    music: {
      track: "track" in m ? cleanMedia(env, userId, m.track, ["audio", "video"]) : base.music.track,
      volume: Number.isFinite(vol) ? Math.max(0, Math.min(100, Math.round(vol))) : base.music.volume,
    },
  };
}

/** Fill in anything missing (older reels and users made before styles existed). */
export function fullStyle(s: Partial<ReelStyle> | undefined, fallback: ReelStyle): ReelStyle {
  if (!s) return structuredClone(fallback);
  return {
    caption: { ...fallback.caption, ...(s.caption || {}) },
    music: { ...fallback.music, ...(s.music || {}) },
    brand: { ...fallback.brand, ...(s.brand || {}) },
  };
}

/** Every uploaded file a reel uses (scene pictures/clips, logo, music). */
export function scriptAssets(script: Script): Media[] {
  const out: Media[] = [];
  for (const sc of script.scenes) if (sc.media) out.push(sc.media);
  if (script.style?.brand.logo) out.push(script.style.brand.logo);
  if (script.style?.music.track) out.push(script.style.music.track);
  return out;
}

export function styleAssets(style: ReelStyle): Media[] {
  return [style.brand.logo, style.music.track].filter(Boolean) as Media[];
}
