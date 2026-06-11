# Word Garden — Principal-Level Code Audit
**Date:** June 11, 2026  
**Auditor:** Claude (Sonnet 4.6)  
**Scope:** Full repository review — no code was modified

---

## Executive Summary

**Overall Health Grade: C+**

Word Garden is a charming, well-designed vocabulary PWA. The UI is polished, the two-layer persistence architecture (localStorage + MongoDB) is sound, and the React patterns are mostly idiomatic. However, the codebase has accumulated a significant amount of technical debt from rapid, iterative feature development: three confirmed runtime crashes in the live app, a security hole on the push-notification cron endpoint, and six orphaned files that are compiled into the bundle but never used.

**Top 3 Risks:**
1. The "Full Mix" game mode **crashes the app at runtime** because it still routes to the removed `unscramble` game type, which has no component in `GAME_MAP`.
2. The "AI Fill" button in **MyWordsScreen crashes on use** — `fetchDefinition` is called but was never imported into that file.
3. **Every user who played today still receives a push notification** because `lastPlayedDate` is stored as a locale string (`"Thu Jun 11 2026"`) but the cron job compares it against an ISO string (`"2026-06-11"`) — they will never match.

**Top 3 Opportunities:**
1. A single `GAME_MAP` / `buildTypedQuestions` sync pass eliminates the mix-mode crash and keeps future game additions consistent.
2. Extracting the `CountdownTimer` component into a shared `src/games/shared/CountdownTimer.jsx` removes the duplicated implementation and the stale-closure risk that exists in `WordHuntGame` but was already fixed in `MemoryMatchGame`.
3. The six dead-code files (`AddWordsScreen`, `BooksScreen`, `HomeScreen`, `ProfileScreen`, `RewardsScreen`, `UnscrambleGame`) add ~700 lines to the bundle and are a maintenance trap — deleting them is zero-risk.

---

## Phase 1 — Repo Map

### Purpose
A mobile-first Progressive Web App for children to learn vocabulary through mini-games. Words come from built-in Sudha Murthy / Ruskin Bond books, supplemented by a user-curated word bank. Players earn XP, gems, and streaks across 12 distinct game types.

### Stack
| Layer | Technology |
|---|---|
| Frontend | React 18, Vite 5, inline CSS-in-JS (no Tailwind/styled-components) |
| State | React `useState` / `useRef`; no global store |
| Persistence | localStorage (primary) + MongoDB Atlas via Mongoose (sync) |
| Backend (production) | Vercel Serverless Functions (`api/` directory) |
| Backend (local dev) | Express 4 (`server/index.js`) |
| Push notifications | Web Push API + VAPID + Vercel Cron |
| Fonts | Google Fonts (Lora, Nunito) via `index.html` |

### Key Directories
```
api/             Vercel serverless handlers (progress, words, share, subscribe, notify)
server/          Express dev server (mirrors api/ logic) + Mongoose models
src/
  App.jsx        Root: nav state, loading splash, push-subscribe trigger
  context/       ThemeContext — 4 themes, persisted to localStorage
  data/          vocab.js (word data), questions.js (question builders), themes.js
  games/         13 game components (12 live + 1 dead)
  screens/       10 screen components (4 live + 6 dead)
  utils/         progress.js, userWords.js, notifications.js, recentWords.js, ai.js, shuffle.js
public/          sw.js (service worker), manifest.json, icons
```

### Surprises
- The live navigation is a simple 3-screen `screen` string in `App.jsx`; five fully-built older screens (`HomeScreen`, `BooksScreen`, `ProfileScreen`, `RewardsScreen`, `AddWordsScreen`) are compiled but unreachable.
- The server (`server/index.js`) and the Vercel API functions (`api/`) implement the same routes independently — two separate implementations of the same logic.
- There are zero tests and no linter configured.

---

## Phase 2 — Audit Report

### 🔴 Critical Findings

---

**C-01 — "Full Mix" game mode crashes the app**
- **File:** `src/data/questions.js:350`
- **What:** `buildTypedQuestions` for `type === "mix"` includes `"unscramble"` in the rotation: `shuffle(["definition", "listen", "spell", "hangman", "unscramble", "flashcard"])`. The `unscramble` type gets dispatched through `makeQuestion()` → `LessonRunner` → `GAME_MAP["unscramble"]` which is `undefined`. React renders `undefined` as a component → runtime crash.
- **Why it matters:** Full Mix is prominently listed on the home screen. Any user who taps it will get a white screen.
- **Severity: Critical**

---

**C-02 — AI Fill button in MyWordsScreen crashes on click**
- **File:** `src/screens/MyWordsScreen.jsx:22`
- **What:** The `fetchMeaning` helper on line 22 calls `fetchDefinition(word)`. The file imports `fetchAllDefinitions` from `../utils/ai` (line 6) but never imports `fetchDefinition`. This is an uncaught `ReferenceError` at runtime.
- **Why it matters:** The AI Fill button is a featured affordance in the word-adding flow. Tapping it crashes the component.
- **Severity: Critical**

---

**C-03 — Push notifications fire for users who already played today**
- **File:** `api/notify.js:39` vs `src/utils/progress.js:103,126`
- **What:** `recordGameResult()` sets `lastPlayedDate = new Date().toDateString()` which produces a locale string like `"Thu Jun 11 2026"`. The cron handler compares: `prog?.data?.lastPlayedDate === today` where `today = new Date().toISOString().slice(0, 10)` = `"2026-06-11"`. These two formats will never be equal. Every subscriber receives a notification every day regardless of whether they played.
- **Why it matters:** Users who play daily will be spammed, which leads to notification opt-outs and app uninstalls.
- **Severity: Critical**

---

### 🟠 High Findings

---

**H-01 — `/api/notify` is an open, unauthenticated endpoint when `CRON_SECRET` is not set**
- **File:** `api/notify.js:25`
- **What:** The auth guard is `if (secret !== process.env.CRON_SECRET && process.env.CRON_SECRET)`. If `CRON_SECRET` is not defined in Vercel environment variables (which the README never mentions), `process.env.CRON_SECRET` is `undefined`, the condition short-circuits to `false`, and anyone who issues a GET or POST to `/api/notify` can trigger a mass push notification to all subscribers.
- **Why it matters:** An attacker or curious user can spam all subscribers with notifications, burning through Vercel function invocations and degrading trust.
- **Severity: High**

---

**H-02 — N+1 database query in the cron notifier**
- **File:** `api/notify.js:32–39`
- **What:** The handler fetches all subscriptions with `Subscription.find({})` then, inside a loop, issues a separate `Progress.findOne({ userId: sub.userId })` for every subscriber. With N subscribers, this is N+1 queries.
- **Why it matters:** On free-tier MongoDB Atlas (M0), connection counts and operation limits are tight. With even 50 subscribers this becomes 51 DB round-trips on a cold Vercel invocation, easily hitting the 10s cron timeout.
- **Fix sketch:** Replace the loop lookup with a single `Progress.find({ userId: { $in: subs.map(s => s.userId) } })` and build a `Map<userId, progress>` before iterating.
- **Severity: High**

---

**H-03 — No input size validation on word-bank PUT endpoint**
- **File:** `api/words/[userId].js` (no size check); `api/share/index.js` (no word count limit)
- **What:** A PUT to `/api/words/:userId` accepts `req.body` directly and stores it as the full `words` array. There is no check on array length or total byte size. Similarly, `api/share/index.js` stores whatever `words` array is sent.
- **Why it matters:** A malicious or buggy client could write megabytes of data per user, exhausting MongoDB Atlas free-tier storage (512 MB) and causing `saveUserWords` to silently fail for all users sharing the same cluster.
- **Severity: High**

---

**H-04 — `saveUserWords` has no debounce — fires a PUT on every word add/remove**
- **File:** `src/utils/userWords.js:12–14` vs `src/utils/progress.js:52–57`
- **What:** `saveUserWords` calls `pushWordsToServer(words).catch(() => {})` synchronously after every local write. `saveProgress` has a 1500 ms debounce (`_pushTimer`). Adding three words rapidly fires three separate MongoDB upserts. This is inconsistent design and burns Vercel function invocations.
- **Severity: High**

---

### 🟡 Medium Findings

---

**M-01 — Duplicate `CountdownTimer` implementation with inconsistent stale-closure protection**
- **Files:** `src/games/WordHuntGame.jsx:9–67` and `src/games/MemoryMatchGame.jsx:9–67`
- **What:** Both files define an identical `CountdownTimer` component. The `MemoryMatchGame` version was fixed with an `onExpireRef` pattern (ref updated in `useEffect`) to prevent stale closure. `WordHuntGame`'s version was not updated and still passes `onExpire` directly — if `handleExpire` ever closes over stale state, it will silently score incorrectly.
- **Severity: Medium**

---

**M-02 — Duplicate `shuffle` function**
- **Files:** `src/data/questions.js:6–13` (private, not exported) and `src/utils/shuffle.js` (exported)
- **What:** Two identical Fisher-Yates implementations exist. `questions.js` defines its own local copy; `utils/shuffle.js` is only imported by `MemoryMatchGame.jsx`. This is harmless today but will cause confusion when modifying either.
- **Severity: Medium (Low effort to fix)**

---

**M-03 — `unscramble` still present in `mix` mode question builder and `makeQuestion` dispatcher**
- **File:** `src/data/questions.js:313, 350, 360`
- **What:** Even after removing `unscramble` from the game list and `GAME_MAP`, three references remain in `questions.js`: the `makeQuestion` `case "unscramble"` branch, the `mix` type array inclusion, and the dedicated `if (type === "unscramble")` path. This is the direct cause of bug C-01. All three must be removed together.
- **Severity: Medium (part of C-01 fix)**

---

**M-04 — `buildQuestions()` (legacy function) calls undefined `makePictureQuestion`**
- **File:** `src/data/questions.js:151`
- **What:** The legacy `buildQuestions()` function (which is no longer called anywhere) has a `case "picture": return makePictureQuestion(wordObj, words)`. `makePictureQuestion` is never defined in this file. If this branch were ever reached it would throw a `ReferenceError`. The function itself is dead code but it's a trap.
- **Severity: Medium**

---

**M-05 — `MESSAGES` array defined inside component body in `LoadingScreen`**
- **File:** `src/App.jsx:79–84`
- **What:** The `MESSAGES` array is declared inside the `LoadingScreen` function body. React recreates it on every render. Additionally, line 149 sets `key: msgIdx` as a style property (a no-op) when the intent was clearly to animate the message change — the message text changes but the element is never remounted, so there is no transition animation.
- **Severity: Medium**

---

**M-06 — Streak date format is locale-dependent and timezone-unsafe**
- **File:** `src/utils/progress.js:103,110,126`
- **What:** `lastPlayedDate` is stored via `new Date().toDateString()` which produces a locale-formatted string (e.g. `"Thu Jun 11 2026"`). This is sensitive to the device locale and to midnight timezone boundaries. A user playing at 11:50 PM in UTC+5:30 has today == "Thu Jun 12 2026" while the server (UTC) thinks it's "Thu Jun 11 2026". Additionally, this bug is the root cause of **C-03** because the cron job uses ISO format.
- **Severity: Medium (blocks fixing C-03 properly)**

---

**M-07 — Share code collision degrades silently after 5 retries**
- **File:** `api/share/index.js:30–35`
- **What:** The retry loop tries up to 5 codes and then calls `Share.create({ code, ... })` unconditionally. If all 5 generated codes collide with existing records (extremely unlikely but possible at scale), `Share.create` throws a MongoDB duplicate-key error, which is caught by the outer try/catch and returned as a generic 500. The user has no indication that a retry would succeed.
- **Severity: Low-Medium**

---

### 🔵 Low Findings

---

**L-01 — Six orphaned screen files compiled into bundle but never imported**
- **Files:** `src/screens/AddWordsScreen.jsx`, `src/screens/BooksScreen.jsx`, `src/screens/HomeScreen.jsx`, `src/screens/ProfileScreen.jsx`, `src/screens/RewardsScreen.jsx`, `src/games/UnscrambleGame.jsx`
- **What:** None of these files are imported by any reachable component. They are remnants of an earlier navigation architecture. Vite's tree-shaking should eliminate them from the prod bundle (they have no side effects), but they clutter the codebase and confuse future developers.
- **Note:** `AddWordsScreen` is particularly dangerous — it has a second version of the "Add Word" sheet that does NOT include the emoji picker, the MeaningsPicker, or the Share/Import features that `MyWordsScreen`'s inline version does. If it were ever accidentally re-routed to, users would get a degraded experience.
- **Severity: Low**

---

**L-02 — Wildcard CORS on all API endpoints**
- **Files:** All files in `api/`
- **What:** Every handler sets `Access-Control-Allow-Origin: *`. This means any website can read or write any user's progress/words if they know the UUID. Since there is no authentication beyond the UUID, the UUID is both the identity and the credential. For a children's educational app, this is an acceptable trade-off but should be a documented decision.
- **Severity: Low (by design, but undocumented)**

---

**L-03 — `vite.config.js.timestamp-*.mjs` files committed to repository**
- **Files:** `vite.config.js.timestamp-1778757711690-*.mjs` (×3)
- **What:** These are Vite internal cache artefacts that should be in `.gitignore`. They are currently checked in, polluting git history and confusing tools that scan all JS files.
- **Severity: Low**

---

**L-04 — `server/index.js` duplicates all API logic from `api/`**
- **Files:** `server/index.js` vs `api/progress/[userId].js`, `api/words/[userId].js`
- **What:** The Express dev server replicates the routes `/api/progress/:userId` (GET+PUT) and `/api/words/:userId` (GET+PUT). The Vercel functions do the same. They share Mongoose models but not the handler logic. Any bug fix or new validation must be applied in both places.
- **Severity: Low (High effort to unify, low risk to leave)**

---

**L-05 — README is stale**
- **File:** `README.md`
- **What:** The README references the old directory structure (e.g., lists `utils/color.js` as the only utility; doesn't mention `api/`, `server/`, `utils/notifications.js`, etc.). A new developer following it would be confused immediately.
- **Severity: Low**

---

### ✅ Strengths

- **Two-layer persistence is well-designed.** The localStorage-first, server-sync-second pattern with the `syncFromServer` merge guard (`if serverData.xp >= local.xp`) is correct and resilient to offline use.
- **Stale-closure bug in `MemoryMatchGame` was properly identified and fixed** using the `useRef` / `onExpireRef` pattern. This is non-obvious React knowledge applied correctly.
- **`api/_db.js` connection caching** is exactly right for serverless — the cached `conn` check prevents a new Mongoose connection on every warm invocation.
- **`recordGameResult` is a pure function.** All game-result logic is computed and returned without side effects; the caller owns the save. This is the correct pattern.
- **Theme system is clean and complete.** Four themes, each with a full semantic color token set, persisted to localStorage with a clean `useTheme()` hook.
- **`recentWords` deduplication** is a thoughtful UX feature that prevents word repetition across sessions, implemented cleanly.
- **Service worker cache strategy** correctly passes API calls to the network and caches only static assets.
- **VAPID keys are not hardcoded** in source — they use `import.meta.env` / `process.env` correctly.

---

## Phase 3 — Improvement Strategy

### Theme 1: Game Registry Desync
**Root cause:** The game system has three independent registries that must be kept in sync manually: `ALL_GAMES` (LessonScreen), `GAME_MAP` (LessonRunner), and `buildTypedQuestions` (questions.js). Every game addition/removal requires updating all three, and the unscramble removal only updated two of them, causing C-01.

**Target state:** A single source-of-truth `GAME_REGISTRY` object (type → {component, questionBuilder, label, emoji}) that is imported by all three consumers. Adding or removing a game requires editing one object.

**Trade-off:** This requires restructuring `questions.js`, `LessonRunner`, and `LessonScreen`. Medium refactor, but eliminates an entire class of regression.

### Theme 2: Date/Time Inconsistency
**Root cause:** Dates are represented in two formats (`toDateString()` locale string and ISO `YYYY-MM-DD`) across the codebase. This causes C-03 (push notifications ignore played-today flag) and M-06 (streak is locale/timezone-sensitive).

**Target state:** All dates stored as ISO strings (`YYYY-MM-DD`). One `toISODate()` helper used everywhere.

**Trade-off:** Existing stored data uses the old format. Migration note: stored `lastPlayedDate` values in MongoDB will not match until users play again (one-time miss is acceptable).

### Theme 3: Missing Input Validation on API Layer
**Root cause:** The API was built API-first without a threat model. Endpoints accept arbitrary payloads without size checks.

**Target state:** Each PUT endpoint validates array length and total byte size. The notify endpoint requires `CRON_SECRET` unconditionally (remove the `&& process.env.CRON_SECRET` escape hatch).

**Trade-off:** Low effort, zero risk of breaking existing clients.

### Theme 4: Dead Code Accumulation
**Root cause:** The navigation architecture was refactored midway through development, leaving an entire set of screens (Home, Books, Profile, Rewards) and games (Unscramble) compiled but unreachable. No lint rules enforce import coverage.

**Target state:** Delete the 6 dead files. Add a lint step (`eslint --no-unused-vars`/`vite-plugin-checker`) so future dead code is flagged at build time.

**Trade-off:** Deleting files is irreversible but they are fully backed up in git. The risk is near-zero.

### Theme 5: No Tests, No CI
**Root cause:** The project grew from a prototype with no testing infrastructure added.

**Target state for a project at this maturity:** Not full unit-test coverage, but at minimum: (a) a Vitest test for `recordGameResult` (the most business-critical pure function), (b) a test for `buildTypedQuestions` (the source of C-01), and (c) a GitHub Actions workflow that runs `vite build` and any tests on every push.

**What NOT to fix:** Don't add end-to-end browser tests (Playwright/Cypress) — the overhead is not justified for a solo-maintainer educational app at this stage.

### Done Signals
- `vite build` completes with zero warnings on CI
- "Full Mix" game plays 5 rounds without error
- AI Fill works in both Add Word sheets
- Push notifications are not sent to users who played today (verifiable in `/api/notify` response: `skipped` count > 0 after playing)
- Zero files in `src/` that are not reachable from `App.jsx`

---

## Phase 4 — Task Plan

### Quick Wins (< 2 hours each, high impact)

| # | Title | What | File(s) | Effort |
|---|---|---|---|---|
| QW-1 | Fix mix-mode crash | Remove `"unscramble"` from `mixTypes` array and `makeQuestion` case | `questions.js:313,350,360` | S |
| QW-2 | Fix MyWordsScreen AI Fill crash | Add `fetchDefinition` to the import from `../utils/ai` or delete the wrapper and call `fetchAllDefinitions` directly | `MyWordsScreen.jsx:6,22` | S |
| QW-3 | Fix push notification date comparison | Normalise notify.js `today` to use `toDateString()` to match stored format (or fix progress.js — see M-06) | `api/notify.js:36` | S |
| QW-4 | Harden notify endpoint | Remove `&& process.env.CRON_SECRET` — always require secret; document the env var | `api/notify.js:25` | S |
| QW-5 | Move `MESSAGES` out of component | Move to module scope; fix `key` to be a React `key` prop on the text span, not a style prop | `App.jsx:79,149` | S |
| QW-6 | Delete dead-code files | Delete the 6 orphaned files; verify `vite build` still passes | 6 files | S |
| QW-7 | Add word-bank PUT size guard | Add `if (!Array.isArray(req.body) || req.body.length > 500)` check | `api/words/[userId].js` | S |
| QW-8 | Debounce `saveUserWords` | Copy the `_pushTimer` debounce pattern from `progress.js` into `userWords.js` | `userWords.js` | S |

---

### Milestone 0 — Safety Net

#### Task 0.1 — Add CI via GitHub Actions
**Description:** Add `.github/workflows/ci.yml` that runs `npm ci`, `vite build`, and a placeholder test script on every push to `main` and every PR. This ensures the build is never silently broken.

**Files:** `.github/workflows/ci.yml` (new)

**Acceptance criteria:** Every push to `main` runs the build. A broken import (like C-01/C-02) is caught before deployment.

**Effort:** S | **Risk:** None

**Implementation sketch:**
```yaml
name: CI
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci
      - run: npm run build
```

---

#### Task 0.2 — Add ESLint with no-unused-vars
**Description:** Add `eslint` and `@eslint/js` as dev dependencies. Configure a minimal flat config that catches undefined variables and unused imports. Add `"lint": "eslint src/"` to `package.json` scripts and add it to CI.

**Files:** `eslint.config.js` (new), `package.json`

**Acceptance criteria:** `npm run lint` exits non-zero when `fetchDefinition` is used but not imported.

**Effort:** S | **Risk:** Lint errors may surface on first run — treat as informational until fixed

---

### Milestone 1 — Critical Fixes

#### Task 1.1 — Fix All Three Critical Bugs (C-01, C-02, C-03) [QW-1 + QW-2 + QW-3]

**Description:** Three separate one-line or two-line fixes. Bundle them into a single commit.

**C-01 fix (`questions.js`):** Remove `"unscramble"` from the `mixTypes` shuffle array (line 350). Remove the `case "unscramble"` from `makeQuestion` (line 313). Remove the `if (type === "unscramble")` branch (line 360). Keep `makeUnscrambleQuestion` and `makeLetterDropQuestion` since the function may still be useful.

**C-02 fix (`MyWordsScreen.jsx`):** Change line 6 from `import { fetchAllDefinitions } from "../utils/ai"` to `import { fetchAllDefinitions, fetchDefinition } from "../utils/ai"`. Delete the `fetchMeaning` wrapper (lines 20–23) and call `fetchDefinition` directly in `handleAiFill` (or keep the wrapper, just add the import).

**C-03 fix (`api/notify.js`):** Change line 36 from:
```js
const today = new Date().toISOString().slice(0, 10);
```
to:
```js
const today = new Date().toDateString();
```
This matches how `lastPlayedDate` is stored in `recordGameResult`. (The proper long-term fix is M-06 — normalise everything to ISO — but this is the safe, immediate fix.)

**Files:** `src/data/questions.js`, `src/screens/MyWordsScreen.jsx`, `api/notify.js`

**Acceptance criteria:**
- Full Mix plays 5 rounds without crashing
- AI Fill in MyWordsScreen returns definitions
- Cron response JSON shows `skipped > 0` for users who played today

**Effort:** S | **Risk:** Very low — all surgical one-line changes

---

#### Task 1.2 — Harden the Notify Endpoint [QW-4]

**Description:** The auth guard `if (secret !== process.env.CRON_SECRET && process.env.CRON_SECRET)` bypasses auth when the env var is missing. Change it to always require the secret:

```js
if (!process.env.CRON_SECRET) {
  console.error("CRON_SECRET env var is not set — refusing all notify requests");
  return res.status(500).json({ error: "Server misconfiguration" });
}
if (secret !== process.env.CRON_SECRET)
  return res.status(401).json({ error: "Unauthorised" });
```

Add `CRON_SECRET` to the `.env.example` and `README.md`.

**Files:** `api/notify.js`, `.env.example`, `README.md`

**Acceptance criteria:** A GET to `/api/notify` without the correct secret returns 401 or 500, never proceeds.

**Effort:** S | **Risk:** None if `CRON_SECRET` is already set in Vercel env vars

---

### Milestone 2 — High-Leverage Improvements

#### Task 2.1 — Fix the Streak Date Format (M-06, enables proper C-03 fix)

**Description:** Replace all usages of `new Date().toDateString()` in `recordGameResult` with `new Date().toISOString().slice(0, 10)`. This makes `lastPlayedDate` an ISO string everywhere, matching what `notify.js` uses (after reverting the C-03 quick fix) and what `history` entries already use. Update the quick fix in Task 1.1 accordingly.

**Files:** `src/utils/progress.js:103,110,126`

**Acceptance criteria:** `lastPlayedDate` stored in localStorage is `"2026-06-11"` format, not `"Thu Jun 11 2026"`. Streak still increments correctly after a midnight boundary.

**Effort:** S | **Risk:** Low. Users with existing stored `lastPlayedDate` in old format will have their streak reset once (one-time "miss"). This is acceptable.

---

#### Task 2.2 — Extract shared `CountdownTimer` component (M-01)

**Description:** Create `src/games/shared/CountdownTimer.jsx` with the fixed `onExpireRef` pattern from `MemoryMatchGame`. Replace the duplicate implementations in `WordHuntGame.jsx` and `MemoryMatchGame.jsx` with imports. This also closes the stale-closure risk in WordHuntGame.

**Files:** `src/games/shared/CountdownTimer.jsx` (new), `src/games/WordHuntGame.jsx`, `src/games/MemoryMatchGame.jsx`

**Acceptance criteria:** Both timer instances render identically. A single edit to `CountdownTimer.jsx` affects both games. WordHunt timer's `onExpire` uses `onExpireRef`.

**Effort:** M | **Risk:** Low — purely structural, no logic change

---

#### Task 2.3 — Add API input validation & debounce for word saves (H-03, H-04)

**Description:** (a) In `api/words/[userId].js` PUT handler, add `if (!Array.isArray(req.body) || req.body.length > 500) return res.status(400).json({ error: "Too many words" })`. (b) Add a 1500 ms debounce to `saveUserWords` in `userWords.js` using the same `_pushTimer` pattern as `saveProgress`.

**Files:** `api/words/[userId].js`, `src/utils/userWords.js`

**Acceptance criteria:** Adding a word does not fire an immediate PUT; the PUT fires ~1500 ms after the last change. A direct API call with 501 words returns 400.

**Effort:** S | **Risk:** None

---

#### Task 2.4 — Fix N+1 query in notify cron (H-02)

**Description:** Replace the per-user `Progress.findOne` loop with a single `Progress.find({ userId: { $in: userIds } })` call before the loop, then look up each user from a Map.

**Files:** `api/notify.js`

**Implementation sketch:**
```js
const subs = await Subscription.find({});
const userIds = [...new Set(subs.map(s => s.userId))];
const progDocs = await Progress.find({ userId: { $in: userIds } });
const progMap = new Map(progDocs.map(p => [p.userId, p.data]));

for (const sub of subs) {
  const data = progMap.get(sub.userId);
  if (data?.lastPlayedDate === today) { skipped++; continue; }
  // ... send notification
}
```

**Acceptance criteria:** The notify function issues exactly 2 DB queries (find subscriptions + find progress), regardless of subscriber count.

**Effort:** S | **Risk:** None

---

### Milestone 3 — Quality & Polish

#### Task 3.1 — Normalise the AI Fill flow in AddWordsScreen (duplicate of MyWordsScreen version)

**Description:** `AddWordsScreen.jsx` is orphaned but its `AddWordSheet` uses `fetchDefinition` (single definition, no picker) while `MyWordsScreen`'s version uses `fetchAllDefinitions` (picker). If `AddWordsScreen` is ever revived, it provides a degraded experience. Either delete it (recommended) or update it to match.

**Effort:** S (delete) / M (update) | **Risk:** None if deleted

---

#### Task 3.2 — Delete Vite timestamp artefact files and update `.gitignore`

**Description:** Delete `vite.config.js.timestamp-*.mjs` files. Add `vite.config.js.timestamp*` to `.gitignore`.

**Files:** 3 artefact files, `.gitignore`

**Effort:** S | **Risk:** None

---

#### Task 3.3 — Update README to reflect current architecture

**Description:** The README mentions an old project structure. Update it to show the current `api/`, `server/`, and full `utils/` directory. Add the required Vercel environment variables (VAPID keys, MONGODB_URI, CRON_SECRET) as a deployment checklist.

**Effort:** S | **Risk:** None

---

#### Task 3.4 — Add basic Vitest tests for core pure functions

**Description:** Add Vitest and write tests for `recordGameResult` (tests streak increment, XP accumulation, history append) and `buildTypedQuestions` (tests that all returned `type` values exist as keys in a provided `GAME_MAP`). The latter test would have caught C-01 automatically.

**Files:** `src/utils/progress.test.js` (new), `src/data/questions.test.js` (new), `package.json`, `vite.config.js`

**Acceptance criteria:** `npm test` passes. A test asserts that `buildTypedQuestions(lesson, "mix", 5).every(q => GAME_MAP[q.type])`.

**Effort:** M | **Risk:** None

---

## Summary Task Table

| Priority | ID | Title | Effort | Risk |
|---|---|---|---|---|
| 🔴 Immediate | QW-1 | Remove unscramble from mix mode | S | None |
| 🔴 Immediate | QW-2 | Fix fetchDefinition import in MyWordsScreen | S | None |
| 🔴 Immediate | QW-3 | Fix push notification date comparison | S | None |
| 🔴 Immediate | QW-4 | Harden notify endpoint auth | S | None |
| 🟠 High | QW-5 | Move MESSAGES constant out of component | S | None |
| 🟠 High | QW-6 | Delete 6 dead-code files | S | None |
| 🟠 High | QW-7 | Add word-bank PUT size guard | S | None |
| 🟠 High | QW-8 | Debounce saveUserWords | S | None |
| 🟠 High | 1.2 | Harden notify endpoint | S | None |
| 🟠 High | 2.1 | Fix streak date format | S | Low |
| 🟠 High | 2.3 | API input validation + debounce | S | None |
| 🟠 High | 2.4 | Fix N+1 query in notify cron | S | None |
| 🟡 Medium | 0.1 | GitHub Actions CI | S | None |
| 🟡 Medium | 0.2 | Add ESLint | S | None |
| 🟡 Medium | 2.2 | Extract shared CountdownTimer | M | Low |
| 🔵 Low | 3.1 | Normalise AddWordsScreen AI Fill | S | None |
| 🔵 Low | 3.2 | Delete Vite artefact files | S | None |
| 🔵 Low | 3.3 | Update README | S | None |
| 🔵 Low | 3.4 | Add Vitest tests | M | None |

---

## Open Questions

1. **Cross-device identity:** The UUID-in-localStorage approach means a user who clears browser storage loses all their progress. Is this acceptable, or should there be a user-visible ID/PIN they can note down?

2. **Vocab data expansion:** The built-in word list is only ~24 words across 3 books and 4 lessons. At `ROUNDS = 5`, the "recent words" filter will quickly exhaust the available pool for most game types. Is the intent that the user *always* uses their own word bank, making the built-in vocab purely illustrative?

3. **Push notification delivery timezone:** The cron fires at `0 8 * * *`. Is this 08:00 UTC? For users in IST (UTC+5:30) that is 1:30 PM. Should the schedule be adjusted, or is a fixed UTC time acceptable?

4. **Server vs Vercel Functions:** `server/index.js` is a complete Express server that duplicates the Vercel functions. Is the Express server intended to remain as a local dev convenience, or is there a plan to retire it in favour of `vercel dev`? Keeping both means bug fixes must be applied in two places.

5. **`fill` game type:** `FillBlankGame` is in `GAME_MAP` (via `LessonRunner`) but is not listed in `ALL_GAMES` on `LessonScreen`. It can never be selected. Is this intentional (hidden/WIP) or an oversight?
