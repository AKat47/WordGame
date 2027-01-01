# Word Garden 🌸

A Duolingo-style vocabulary Progressive Web App (PWA) for children. Kids learn
words taken from Sudha Murthy and Ruskin Bond books through short mini-games,
earning XP, gems and daily streaks. They can build their own word bank, look up
meanings from a free dictionary API, share their word bank with a friend using
a 6-character code, and get a daily reminder push notification.

- **Client:** React 19 + Vite 8 single-page app, installable as a PWA, with a
  hand-written service worker (`public/sw.js`) for offline caching and push.
- **Backend (production):** Vercel Serverless Functions in `api/`, MongoDB
  (Atlas) via Mongoose 9, Web Push (VAPID) sent by a daily Vercel Cron job.
- **Backend (local dev):** a small Express 5 server in `server/` that mirrors
  the progress and word-bank routes.
- **Accounts:** none. Each device gets an anonymous random user ID (UUID) in
  `localStorage`; progress is stored locally first and synced to MongoDB.

---

## Features

### Games

Picked from the home screen ("Choose a game"); each round uses 5 words.

| Game | Type key | What the child does |
|---|---|---|
| Word Meaning | `definition` | Pick the correct definition |
| Listen & Tap | `listen` | Hear the word (speech synthesis), choose the spelling |
| Spell It Out | `spell` | Build the word from a letter bank |
| Hangman | `hangman` | Guess the word one letter at a time |
| Quick Match | `quickmatch` | Connect words with their meanings |
| Memory Match | `memorymatch` | Flip cards to match pairs (timed) |
| Word Hunt | `wordhunt` | Find hidden words in a letter grid (timed) |
| Word Master | `wordmaster` | Fill the blank, no meaning hint |
| Full Mix | `mix` | One question from each of several game types |

Full Mix draws from `definition`, `listen`, `spell`, `hangman`, `flashcard`
and `wordmaster`. `src/screens/LessonRunner.jsx` also has `wordchallenge`,
`wordpuzzle`, `letterdrop` and `wordpairs` components that the home screen
does not currently offer.

### Progress and rewards
- XP per round, 1 gem per 20 XP, daily streak (ISO `YYYY-MM-DD` dates),
  hearts during a round.
- Per-game stats (played, best accuracy, totals) and a 365-entry history shown
  on the **Stats** screen, which can also reset progress.

### My Words (word bank)
- Seeded with the built-in vocabulary (`src/data/vocab.js`) on first launch.
- Add your own words with a meaning, example sentence and emoji; **AI Fill**
  looks the meaning up from [dictionaryapi.dev](https://dictionaryapi.dev)
  (free, no key).
- **Share:** upload the bank and get a 6-character code (valid for 7 days).
  **Import:** enter a friend's code, preview the words, merge them (duplicates
  skipped).

### Other
- 4 colour themes (Storybook, Forest, Twilight, Bubblegum), saved locally.
- Installable PWA (manifest + service worker), works offline for cached
  assets; API calls fall back to a 503 when offline and the app keeps using
  `localStorage`.
- Daily 08:00 UTC push reminder, skipped for users who already played today.

---

## Architecture

```mermaid
flowchart LR
  subgraph Device["Child's device (browser / installed PWA)"]
    UI["React SPA<br/>src/App.jsx, screens, games"]
    LS[("localStorage<br/>userId, progress,<br/>word bank, theme")]
    SW["Service worker<br/>public/sw.js<br/>cache + push handler"]
    UI <--> LS
    UI -- "register /sw.js,<br/>PushManager.subscribe" --> SW
  end

  subgraph Vercel["Vercel"]
    STATIC["Static build<br/>(vite build -> dist/)"]
    subgraph API["Serverless functions (api/)"]
      PROG["/api/progress/:userId<br/>GET, PUT"]
      WORDS["/api/words/:userId<br/>GET, PUT"]
      SHARE["/api/share (POST)<br/>/api/share/:code (GET)"]
      SUB["/api/subscribe/:userId<br/>POST, DELETE"]
      NOTIFY["/api/notify<br/>CRON_SECRET required"]
      HEALTH["/api/health"]
    end
    CRON(["Vercel Cron<br/>0 8 * * *"])
    VAL["server/lib/validation.js<br/>input validation"]
  end

  DB[("MongoDB Atlas<br/>progresses, userwords,<br/>shares (TTL), subscriptions")]
  DICT["dictionaryapi.dev<br/>(definitions)"]
  PUSH["Browser push services<br/>FCM, Mozilla, Apple, WNS"]

  UI -- "HTML/JS/CSS" --> STATIC
  UI -- "fetch /api/* (JSON)" --> API
  UI -- "AI Fill lookup" --> DICT
  API --- VAL
  PROG & WORDS & SHARE & SUB & NOTIFY --> DB
  CRON -- "GET + Authorization: Bearer CRON_SECRET" --> NOTIFY
  NOTIFY -- "web-push (VAPID-signed, encrypted)" --> PUSH
  PUSH -- "push event" --> SW
```

For local development, Vite (port 5173) proxies `/api/*` to the Express
server in `server/index.js` (port 3001), which implements `health`,
`progress` and `words` only (see [Known limitations](#known-limitations)).

### Push notification flow

```mermaid
sequenceDiagram
  autonumber
  participant App as React app
  participant SW as Service worker
  participant PS as Push service (e.g. FCM)
  participant API as /api/subscribe/:userId
  participant DB as MongoDB
  participant Cron as Vercel Cron
  participant N as /api/notify

  App->>App: 2.5 s after launch: requestAndSubscribe()
  App->>App: Notification.requestPermission()
  App->>SW: pushManager.subscribe(VITE_VAPID_PUBLIC_KEY)
  SW->>PS: create subscription
  PS-->>App: subscription (endpoint, p256dh and auth keys)
  App->>API: POST subscription
  API->>API: validate userId, https endpoint on a known push service, keys
  API->>DB: upsert Subscription by endpoint
  Note over Cron,N: every day at 08:00 UTC
  Cron->>N: GET, Authorization: Bearer CRON_SECRET
  N->>N: check secret (timing-safe), configure VAPID keys
  N->>DB: all subscriptions + their users' progress
  loop each subscription
    alt played today (lastPlayedDate == today) or endpoint not allowed
      N->>N: skip
    else
      N->>PS: web-push sendNotification (encrypted payload)
      PS-->>SW: push event
      SW->>SW: showNotification(title, body)
      opt 404/410 from push service
        N->>DB: delete expired subscription
      end
    end
  end
  SW->>App: notificationclick: focus or open the app
```

### Progress sync
1. `loadProgress()` reads `localStorage` at once, so the app works offline.
2. On the home screen, `syncFromServer()` GETs `/api/progress/:userId`; the
   server copy replaces the local one only if it has at least as much XP.
3. After each round, `recordGameResult()` computes the new state and
   `saveProgress()` writes `localStorage` immediately plus a debounced
   (1.5 s) `PUT /api/progress/:userId`.
4. The word bank works the same way through `/api/words/:userId` (the longer
   list wins on startup).

### Data model (MongoDB, `server/models/`)

| Model | Key | Contents |
|---|---|---|
| `Progress` | `userId` (unique) | `data`: `{ xp, gems, streak, lastPlayedDate, gameStats, history }` |
| `UserWords` | `userId` (unique) | `words`: `[{ word, meaning, sentence, image }]` (max 500) |
| `Share` | `code` (unique) | `words`, `ownerName`, `expiresAt` (TTL index, 7 days) |
| `Subscription` | `endpoint` (unique) | `userId`, `keys.p256dh`, `keys.auth` |

---

## Tech stack

| Layer | Technology |
|---|---|
| UI | React 19, inline CSS-in-JS, Google Fonts (Lora, Nunito) |
| Build / dev server | Vite 8, `@vitejs/plugin-react` 6 |
| PWA | `public/manifest.json`, hand-written `public/sw.js` |
| API (prod) | Vercel Serverless Functions (Node.js, ES modules) |
| API (local) | Express 5, `cors`, `dotenv` |
| Database | MongoDB via Mongoose 9 |
| Push | Web Push API + VAPID, `web-push` 4, Vercel Cron |
| Dictionary | dictionaryapi.dev (called from the browser) |
| Tests | Vitest 5, jsdom, Testing Library |
| CI | GitHub Actions, Node 22 |

---

## Repository layout

```
.
├── api/                       Vercel serverless functions
│   ├── _db.js                 cached Mongoose connection (MONGODB_URI)
│   ├── health.js              GET /api/health
│   ├── notify.js              daily push sender (Vercel Cron, CRON_SECRET)
│   ├── progress/[userId].js   GET/PUT progress blob
│   ├── words/[userId].js      GET/PUT word bank
│   ├── share/index.js         POST: create a share code
│   ├── share/[code].js        GET: fetch a shared word bank
│   └── subscribe/[userId].js  POST/DELETE push subscription
├── server/
│   ├── index.js               Express dev API (health, progress, words)
│   ├── lib/validation.js      shared input validation + cron auth helpers
│   └── models/                Mongoose models (Progress, UserWords, Share, Subscription)
├── public/                    manifest.json, sw.js, icons
├── src/
│   ├── App.jsx                shell, splash, word-bank seeding, push opt-in
│   ├── main.jsx               React root + service worker registration
│   ├── components/            UI primitives (buttons, icons, mascot, nav, ...)
│   ├── context/ThemeContext.jsx
│   ├── data/                  vocab.js, questions.js (question builders), themes.js
│   ├── games/                 one component per game type
│   ├── screens/               LessonScreen (home), LessonRunner, Completion, MyWords, Stats
│   └── utils/                 progress, userWords, notifications, ai (dictionary), shuffle, color
├── tests/                     Vitest suites (client utils, components, API security)
├── .github/workflows/ci.yml   npm ci, npm test, npm run build
├── vercel.json                cron schedule + security headers
├── vite.config.js             dev proxy /api -> localhost:3001
├── vitest.config.js
├── start.command              macOS double-click: install, create .env, run API + UI
├── start-api.command          macOS double-click: run the API only
└── AUDIT.md                   earlier code audit (June 2026)
```

---

## Getting started

Requirements: Node.js 22 (CI version; the app builds on Node 20.19+), npm, and
a MongoDB instance (local `mongod` or a free MongoDB Atlas cluster) if you want
server sync.

```bash
npm ci
cp .env.example .env        # then edit MONGODB_URI if needed
npm run server              # Express API on http://localhost:3001
npm run dev                 # Vite on http://localhost:5173 (proxies /api)
```

The UI works without the API: it keeps everything in `localStorage` and shows
as not synced. On macOS you can also double-click `start.command`.

To run the full Vercel stack locally (share codes, push subscription,
notify), use the Vercel CLI: `vercel dev`.

### Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run server` / `npm start` | Express API (`server/index.js`) |
| `npm run dev:all` | API in the background + Vite |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Run the Vitest suite once |
| `npm run test:watch` | Vitest in watch mode |

---

## Environment variables

Set production values in the Vercel project settings, and local values in
`.env` (git-ignored). Never commit real values. `VITE_*` variables are
compiled into the public JavaScript bundle, so only public values may use
that prefix.

| Name | Required | Purpose | Used in |
|---|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string | `api/_db.js`, `server/index.js` (defaults to `mongodb://localhost:27017/word-garden` locally) |
| `PORT` | No | Express API port (default 3001) | `server/index.js` |
| `CRON_SECRET` | Yes, for push | Protects `/api/notify`. Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`; manual calls can use the `x-cron-secret` header | `api/notify.js` |
| `VAPID_PUBLIC_KEY` | Yes, for push | VAPID public key | `api/notify.js` |
| `VAPID_PRIVATE_KEY` | Yes, for push | VAPID private key (secret, server only) | `api/notify.js` |
| `VAPID_EMAIL` | Yes, for push | Contact email for the VAPID `mailto:` subject | `api/notify.js` |
| `VITE_VAPID_PUBLIC_KEY` | Yes, for push | Same value as `VAPID_PUBLIC_KEY`, used by the browser to subscribe | `src/utils/notifications.js` |
| `VITE_API_URL` | No | API base URL for the client (default `/api`) | `src/utils/progress.js`, `userWords.js`, `notifications.js` |

Generate a VAPID key pair with `npx web-push generate-vapid-keys` and a cron
secret with `openssl rand -hex 32`. Without the VAPID variables the app works
but push notifications are off (`/api/notify` answers 500, the client skips
subscribing).

---

## API reference

All routes take and return JSON. `:userId` must be a UUID.

| Method and path | Body | Notes |
|---|---|---|
| `GET /api/health` | | `{ ok: true }` |
| `GET /api/progress/:userId` | | Stored progress, or `null` |
| `PUT /api/progress/:userId` | progress object (max 256 KB) | Upsert |
| `GET /api/words/:userId` | | Word list, or `[]` |
| `PUT /api/words/:userId` | `[{ word, meaning?, sentence?, image? }]` (max 500) | Upsert; unknown fields dropped |
| `POST /api/share` | `{ words, ownerName? }` | `201 { code, expiresAt }`, code valid 7 days |
| `GET /api/share/:code` | | `{ words, ownerName, count, expiresAt }`, 404 or 410 when unknown or expired |
| `POST /api/subscribe/:userId` | push subscription JSON | Endpoint must be https on a known push service |
| `DELETE /api/subscribe/:userId` | `{ endpoint }` | Removes that user's subscription |
| `GET/POST /api/notify` | | Requires the cron secret header; `{ ok, sent, skipped, removed }` |

---

## Tests

```bash
npm test
```

Vitest runs in jsdom with Testing Library (`tests/setup.js` stubs `fetch` so
tests never hit the network):

- `tests/utils.test.js`, `tests/questions.test.js`: helpers and question builders
- `tests/progress.test.js`: progress and word-bank persistence, sync, share
  code client, sanitising of shared words
- `tests/components.test.jsx`: theme provider, UI components, games,
  LessonRunner flow
- `tests/api-security.test.js` (Node environment): validation helpers and the
  `api/` handlers with mocked Mongoose models and `web-push` (user-ID checks,
  payload limits, push endpoint allowlist, cron authentication, generic error
  messages)

## CI

`.github/workflows/ci.yml` runs on every push and pull request on Node 22:
`npm ci`, `npm test`, `npm run build`.

## Deployment

Deployed on Vercel from GitHub:

1. Vercel builds the Vite app (`npm run build`, output `dist/`) and deploys
   each file in `api/` as a serverless function (files starting with `_` are
   helpers, not routes).
2. `vercel.json` schedules `GET /api/notify` daily at 08:00 UTC and adds basic
   security headers (`X-Content-Type-Options`, `Referrer-Policy`,
   `X-Frame-Options`, `Permissions-Policy`, and `no-cache` for `sw.js`).
3. Set the environment variables above in the Vercel project, then redeploy
   (changes to `VITE_*` variables need a rebuild).
4. In MongoDB Atlas, allow connections from Vercel and use a database user
   limited to this database.

---

## Security model

- There are no accounts. The random user ID in `localStorage` is the only key
  to a user's server data, so anyone who learns it can read or overwrite that
  progress and word bank. New IDs use `crypto.randomUUID()`.
- The server validates every input (`server/lib/validation.js`): UUID-shaped
  user IDs, size-limited progress, a 500-word cap with bounded string fields,
  share-code format, and push endpoints limited to https on known browser push
  services, so the notify job cannot be made to call arbitrary URLs.
- Only the holder of `CRON_SECRET` can trigger notifications, and it is never
  accepted in the query string.
- Words imported from a share code are sanitised on the client before they are
  saved.
- Error responses are generic; details go to the server logs only.

## Known limitations

- **No authentication or rate limiting.** Data is tied to an anonymous ID
  that acts as a bearer secret; the ID appears in request paths (and so in access logs),
  and the share and subscribe endpoints can be called by anyone. Clearing
  browser storage loses the link to the server data.
- The Express dev server only implements `health`, `progress` and `words`;
  share codes, push subscription and notify need `vercel dev` or a deployment.
  The two backends are separate implementations that must be kept in step.
- Progress sync is "most XP wins" and the word bank is "longest list wins";
  there is no merge, so edits on two devices can overwrite each other.
- The daily reminder uses UTC dates for "played today" and fires at 08:00 UTC
  for everyone.
- The word bank is capped at 500 words on the server; a larger bank stays
  local-only.
- `/api/notify` sends to subscribers one by one, which will get slow with many
  subscribers (Vercel function time limit).
- Service worker caching is hand-written, with no versioned precache of the
  hashed build assets.
