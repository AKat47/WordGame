/* ── Shared request validation for the Vercel api/ functions and the ──
 * local Express server. Pure functions: no I/O, no Mongoose.
 * ------------------------------------------------------------------- */
import { timingSafeEqual, randomInt } from "node:crypto";

/* ── User IDs ────────────────────────────────────────────────────── *
 * The client generates a v4-style UUID (src/utils/progress.js). Only  *
 * accept that exact shape, so a query value can never be an array,   *
 * an object or an arbitrary string.                                   */
const USER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUserId(id) {
  return typeof id === "string" && USER_ID_RE.test(id);
}

/* ── Progress blob ───────────────────────────────────────────────── */
export const MAX_PROGRESS_BYTES = 256 * 1024; // history is capped at 365 entries client-side

export function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Returns an error string, or null when the progress payload is acceptable. */
export function validateProgress(body) {
  if (!isPlainObject(body)) return "Body must be a progress object";
  let size;
  try { size = Buffer.byteLength(JSON.stringify(body)); } catch { return "Body is not serialisable"; }
  if (size > MAX_PROGRESS_BYTES) return "Progress payload too large";
  return null;
}

/* ── Word lists (word bank + share codes) ────────────────────────── */
export const MAX_WORDS = 500;
const WORD_LIMITS = { word: 100, meaning: 1000, sentence: 1000, image: 32 };

/**
 * Validate and normalise a list of { word, meaning, sentence, image }.
 * Only the known string fields are kept.
 * Returns { words } on success or { error } on failure.
 */
export function sanitizeWordList(list, { max = MAX_WORDS } = {}) {
  if (!Array.isArray(list)) return { error: "words must be an array" };
  if (list.length > max) return { error: `Word list cannot exceed ${max} words` };

  const words = [];
  for (const item of list) {
    if (!isPlainObject(item)) return { error: "Each word must be an object" };
    if (typeof item.word !== "string" || !item.word.trim())
      return { error: "Each word needs a non-empty 'word' string" };
    const clean = {};
    for (const [field, limit] of Object.entries(WORD_LIMITS)) {
      const v = item[field];
      if (v === undefined || v === null) continue;
      if (typeof v !== "string") return { error: `'${field}' must be a string` };
      if (v.length > limit) return { error: `'${field}' is too long (max ${limit})` };
      clean[field] = v;
    }
    words.push(clean);
  }
  return { words };
}

/* ── Share codes ─────────────────────────────────────────────────── */
// Unambiguous characters (no 0/O or 1/I confusion)
export const SHARE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const MAX_OWNER_NAME = 40;

/** Cryptographically random share code. */
export function randomShareCode(len = 6) {
  let code = "";
  for (let i = 0; i < len; i++) code += SHARE_CHARS[randomInt(SHARE_CHARS.length)];
  return code;
}

export function normaliseShareCode(code) {
  if (typeof code !== "string") return null;
  const c = code.trim().toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(c) ? c : null;
}

/* ── Push subscriptions ──────────────────────────────────────────── *
 * /api/notify POSTs to every stored endpoint, so an endpoint must be  *
 * a real browser push service, not an arbitrary URL (SSRF / abuse).   */
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",            // Chrome, Edge (Chromium), Opera, Brave, Samsung Internet
  "android.googleapis.com",        // legacy GCM endpoints
  "push.services.mozilla.com",     // Firefox
  "push.apple.com",                // Safari (macOS / iOS 16.4+)
  "notify.windows.com",            // legacy Edge / Windows (WNS)
];

export function isAllowedPushEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  let url;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some(s => host === s || host.endsWith(`.${s}`));
}

/** Returns an error string, or null when the subscription is acceptable. */
export function validateSubscription(body) {
  if (!isPlainObject(body)) return "Invalid subscription object";
  const { endpoint, keys } = body;
  if (!isAllowedPushEndpoint(endpoint)) return "Unsupported push endpoint";
  if (!isPlainObject(keys)) return "Invalid subscription object";
  for (const k of ["p256dh", "auth"]) {
    if (typeof keys[k] !== "string" || !keys[k] || keys[k].length > 256)
      return "Invalid subscription object";
  }
  return null;
}

/* ── Cron secret ─────────────────────────────────────────────────── *
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; manual      *
 * triggers may use the `x-cron-secret` header. Query-string secrets   *
 * are not accepted (they end up in access logs).                      */
function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function isAuthorisedCron(headers = {}, secret) {
  if (!secret) return false;
  const auth = headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ") && safeEqual(auth.slice(7), secret))
    return true;
  const h = headers["x-cron-secret"];
  return typeof h === "string" && safeEqual(h, secret);
}

/* ── Misc ────────────────────────────────────────────────────────── */
/** Strip credentials from a MongoDB URI before logging it. */
export function redactMongoUri(uri = "") {
  return String(uri).replace(/\/\/[^@/]*@/, "//***@");
}
