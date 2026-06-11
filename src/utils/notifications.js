/* ── Push notification manager ───────────────────────────────────── *
 * Uses the Web Push API (service worker + VAPID) so notifications    *
 * arrive even when the browser/app is closed.                        *
 *                                                                     *
 * Flow:                                                               *
 *  1. requestAndSubscribe()  — ask permission, subscribe SW, POST to  *
 *                               /api/subscribe/:userId                *
 *  2. Vercel cron at 08:00   — calls /api/notify → sends push to      *
 *                               every subscriber who hasn't played     *
 *  3. SW push handler        — shows the notification                  *
 * ------------------------------------------------------------------- */

import { getUserId } from "./progress.js";

const API_BASE     = import.meta.env.VITE_API_URL || "/api";
const VAPID_PUBLIC = import.meta.env.VITE_VAPID_PUBLIC_KEY || "";

/* ── Helpers ─────────────────────────────────────────────────────── */
function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64  = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw     = atob(base64);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

async function getSwReg() {
  if (!("serviceWorker" in navigator)) return null;
  try { return await navigator.serviceWorker.ready; } catch { return null; }
}

async function saveSubscription(sub) {
  const userId = getUserId();
  await fetch(`${API_BASE}/subscribe/${userId}`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify(sub.toJSON()),
  });
}

/* ── Public API ──────────────────────────────────────────────────── */

/**
 * Request permission + subscribe to Web Push.
 * Safe to call multiple times — re-uses existing subscription if present.
 * Returns "granted" | "denied" | "unsupported"
 */
export async function requestAndSubscribe() {
  if (!("Notification" in window) || !("PushManager" in window) || !VAPID_PUBLIC)
    return "unsupported";

  let permission = Notification.permission;
  if (permission === "default")
    permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";

  const reg = await getSwReg();
  if (!reg) return "unsupported";

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly:      true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC),
    });
  }
  await saveSubscription(sub);
  return "granted";
}

/** Unsubscribe and remove from server. */
export async function unsubscribeFromPush() {
  const reg = await getSwReg();
  if (!reg) return;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  const userId = getUserId();
  await fetch(`${API_BASE}/subscribe/${userId}`, {
    method:  "DELETE",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => {});
  await sub.unsubscribe();
}

/** True if there is a currently active push subscription. */
export async function isPushSubscribed() {
  const reg = await getSwReg();
  if (!reg) return false;
  return !!(await reg.pushManager.getSubscription());
}

// Kept for backward-compat with existing App.jsx import
export const requestNotificationPermission = () => Promise.resolve(false);
export const scheduleDailyReminder         = () => {};
