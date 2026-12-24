// Small crypto helpers: password hashing, encrypting saved keys, signing values.
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function randomToken(bytes = 24) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Easy-to-type code like "K7QM-2XPA" (no 0/O/1/I). */
export function friendlyCode(groups = 2) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(groups * 4));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  const out: string[] = [];
  for (let g = 0; g < groups; g++) out.push(chars.slice(g * 4, g * 4 + 4).join(""));
  return out.join("-");
}

export async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

export async function sha1hex(s: string) {
  const d = await crypto.subtle.digest("SHA-1", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- passwords
// PBKDF2 kept modest so a login stays inside the free plan's per-request CPU budget.
// Logins are also rate-limited (see users.ts), which matters more than the iteration count here.
const ITER = 25000;

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64url(salt)}$${b64url(await pbkdf2(password, salt, ITER))}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, iter, salt, hash] = (stored || "").split("$");
  if (kind !== "pbkdf2" || !iter || !salt || !hash) return false;
  const got = b64url(await pbkdf2(password, fromB64url(salt), Number(iter)));
  return safeEqual(got, hash);
}

// ---------------------------------------------------------------- encrypting saved keys (AES-GCM)
const keyCache = new Map<string, CryptoKey>();

async function dataKey(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(secret);
  if (!k) {
    const raw = await crypto.subtle.digest("SHA-256", enc.encode(`reel-studio-saved-keys:${secret}`));
    k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    keyCache.set(secret, k);
  }
  return k;
}

export async function encryptJson(secret: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await dataKey(secret), enc.encode(JSON.stringify(value)));
  return `v1.${b64url(iv)}.${b64url(ct)}`;
}

export async function decryptJson<T>(secret: string, blob: string | null | undefined, fallback: T): Promise<T> {
  if (!blob) return fallback;
  try {
    const [v, iv, ct] = blob.split(".");
    if (v !== "v1") return fallback;
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await dataKey(secret), fromB64url(ct));
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    return fallback; // SESSION_SECRET changed -> saved keys can't be read any more
  }
}
