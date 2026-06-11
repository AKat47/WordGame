/* ── User words — two-layer persistence ─────────────────────────── *
 *  1. localStorage  — instant reads/writes, works offline            *
 *  2. MongoDB (via API) — cross-device, durable                      *
 * ------------------------------------------------------------------ */

import { getUserId } from "./progress.js";

const STORAGE_KEY      = "wordgarden_user_words";
const API_BASE         = import.meta.env.VITE_API_URL || "/api";
const PUSH_DEBOUNCE_MS = 1500; // same cadence as progress.js

/* ── Debounce timer for remote writes (mirrors progress.js pattern) */
let _wordsTimer = null;

/* ── localStorage helpers ───────────────────────────────────────── */

export function loadUserWords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export function saveUserWords(words) {
  // 1. Synchronous local write — never blocks the UI
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(words)); } catch {}
  // 2. Debounced remote write — coalesces rapid saves into one PUT
  clearTimeout(_wordsTimer);
  _wordsTimer = setTimeout(() => {
    pushWordsToServer(words).catch(() => {});
  }, PUSH_DEBOUNCE_MS);
}

/* ── Server helpers ─────────────────────────────────────────────── */

export async function syncWordsFromServer() {
  const userId = getUserId();
  const res = await fetch(`${API_BASE}/words/${userId}`);
  if (!res.ok) throw new Error(`Server responded ${res.status}`);
  return res.json();   // [] if no record yet
}

async function pushWordsToServer(words) {
  const userId = getUserId();
  await fetch(`${API_BASE}/words/${userId}`, {
    method:  "PUT",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify(words),
  });
}

/* ── Dictionary sharing ─────────────────────────────────────────── */

/**
 * Upload current word bank to server, get back a 6-char share code.
 * @param {string} ownerName  optional display name for the recipient
 */
export async function createShareCode(words, ownerName = "") {
  const res = await fetch(`${API_BASE}/share`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({ words, ownerName }),
  });
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  return res.json(); // { code, expiresAt }
}

/**
 * Fetch a shared word bank by code.
 * @returns { words, ownerName, count, expiresAt }
 */
export async function fetchSharedWords(code) {
  const res = await fetch(`${API_BASE}/share/${code.toUpperCase().trim()}`);
  if (res.status === 404) throw new Error("Code not found — check and try again.");
  if (res.status === 410) throw new Error("This code has expired (valid for 7 days).");
  if (!res.ok) throw new Error(`Server error ${res.status}`);
  return res.json();
}
