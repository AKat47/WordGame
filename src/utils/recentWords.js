/* ── Recent word tracker ─────────────────────────────────────────── *
 * Keeps a rolling list of the last MAX_RECENT words played across     *
 * all games so buildTypedQuestions can avoid showing them again.      *
 * Stored in localStorage — resets if the user clears their data.      *
 * ------------------------------------------------------------------ */

const STORAGE_KEY = "wordgarden_recent_words";
const MAX_RECENT  = 25; // words to remember across sessions

/** Return the array of recently used word strings (lowercase). */
export function getRecentWords() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
  } catch { return []; }
}

/**
 * Prepend `words` to the recent list, deduplicate, and cap at MAX_RECENT.
 * @param {string[]} words  - word strings used in the just-finished game
 */
export function addRecentWords(words) {
  if (!words?.length) return;
  const lower   = words.map(w => w.toLowerCase());
  const current = getRecentWords();
  const updated = [...new Set([...lower, ...current])].slice(0, MAX_RECENT);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); } catch {}
}

/** Clear the recent list (e.g. after a progress reset). */
export function clearRecentWords() {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
}
