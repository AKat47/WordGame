import { useState, useEffect, useRef } from "react";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import { FONT_SANS, FONT_SERIF } from "./data/themes";
import LessonScreen  from "./screens/LessonScreen";
import MyWordsScreen from "./screens/MyWordsScreen";
import StatsScreen   from "./screens/StatsScreen";
import { loadProgress } from "./utils/progress";
import { loadUserWords, saveUserWords, syncWordsFromServer } from "./utils/userWords";
import { VOCAB_BOOKS } from "./data/vocab";
import { requestAndSubscribe } from "./utils/notifications";

/* ── Flatten all built-in vocab into one list (deduped) ─────────── */
function getVocabSeed() {
  const seen = new Set(), out = [];
  for (const book of VOCAB_BOOKS)
    for (const lesson of book.lessons)
      for (const w of lesson.words)
        if (!seen.has(w.word)) { seen.add(w.word); out.push(w); }
  return out;
}

const GLOBAL_CSS = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  html, body, #root { height: 100%; }
  body { font-family: ${FONT_SANS}; -webkit-font-smoothing: antialiased; }
  *::-webkit-scrollbar { width: 0; height: 0; }
  @keyframes slideUp   { from { transform: translateY(100%); } to { transform: translateY(0); } }
  @keyframes fadeIn    { from { opacity: 0; } to { opacity: 1; } }
  @keyframes fadeOut   { from { opacity: 1; } to { opacity: 0; } }
  @keyframes floatUp   { 0%{opacity:0;transform:translateY(14px)} 100%{opacity:1;transform:translateY(0)} }
  @keyframes letterPop { 0%{opacity:0;transform:translateY(18px) scale(0.6)} 70%{transform:translateY(-3px) scale(1.1)} 100%{opacity:1;transform:translateY(0) scale(1)} }
  @keyframes spin      { to { transform: rotate(360deg); } }
  @keyframes pulse     { 0%,100%{opacity:1} 50%{opacity:0.4} }
  .wg-loading-out { animation: fadeOut 500ms ease forwards; }

  /* ── Desktop: centred phone shell ── */
  .wg-wrap {
    min-height: 100dvh;
    display: flex; align-items: center; justify-content: center;
    padding: 20px;
  }
  .wg-shell {
    width: 100%; max-width: 412px;
    height: min(892px, calc(100dvh - 40px));
    border-radius: 28px; overflow: hidden;
    box-shadow: 0 24px 64px rgba(0,0,0,0.28), 0 4px 16px rgba(0,0,0,0.12);
    display: flex; flex-direction: column;
    position: relative;
  }

  /* ── Mobile: fill the entire screen ── */
  @media (max-width: 500px) {
    .wg-wrap {
      padding: 0;
      align-items: stretch;
      min-height: 100svh;
      min-height: 100dvh;
    }
    .wg-shell {
      max-width: 100%;
      height: 100svh;
      height: 100dvh;
      border-radius: 0;
      box-shadow: none;
    }
  }
`;

/* ── Loading screen ──────────────────────────────────────────────── */
const SPLASH_LETTERS = "WORD GARDEN".split("");

// Module-level constants — not recreated on every render
const SPLASH_MESSAGES = [
  "Loading words into dictionary",
  "Planting vocabulary seeds",
  "Growing your word garden",
  "Almost ready",
];

function LoadingScreen({ fading }) {
  const { theme: t } = useTheme();
  const [dotCount, setDotCount] = useState(1);
  const [msgIdx,   setMsgIdx]   = useState(0);

  useEffect(() => {
    const dot = setInterval(() => setDotCount(d => (d % 3) + 1), 500);
    const msg = setInterval(() => setMsgIdx(i => (i + 1) % SPLASH_MESSAGES.length), 1800);
    return () => { clearInterval(dot); clearInterval(msg); };
  }, []);

  return (
    <div
      className={fading ? "wg-loading-out" : ""}
      style={{
        position: "absolute", inset: 0, zIndex: 999,
        background: t.bg,
        display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center",
        gap: 0,
        animation: "fadeIn 300ms ease",
        // Stop blocking taps the moment the fade-out begins
        pointerEvents: fading ? "none" : "auto",
      }}
    >
      {/* Animated title letters */}
      <div style={{ display: "flex", gap: 3, marginBottom: 28 }}>
        {SPLASH_LETTERS.map((ch, i) => (
          <span
            key={i}
            style={{
              display: "inline-block",
              fontSize: ch === " " ? 14 : 28,
              fontWeight: 900,
              fontFamily: FONT_SERIF,
              color: ch === " " ? "transparent" : t.primary,
              animation: `letterPop 500ms ${i * 55}ms both`,
              letterSpacing: 0,
            }}
          >
            {ch === " " ? " " : ch}
          </span>
        ))}
      </div>

      {/* Book emoji spinning gently */}
      <div style={{
        fontSize: 72,
        marginBottom: 28,
        display: "inline-block",
        animation: "pulse 2s ease-in-out infinite",
      }}>
        📖
      </div>

      {/* Spinner ring */}
      <div style={{
        width: 36, height: 36, marginBottom: 22,
        border: `4px solid ${t.primarySoft}`,
        borderTop: `4px solid ${t.primary}`,
        borderRadius: "50%",
        animation: "spin 0.9s linear infinite",
      }}/>

      {/* Status message — key forces remount so floatUp animation replays on each change */}
      <div
        key={msgIdx}
        style={{
          fontSize: 14, fontWeight: 700,
          color: t.inkSoft,
          fontFamily: FONT_SANS,
          animation: "floatUp 400ms ease",
          minWidth: 240,
          textAlign: "center",
        }}
      >
        {SPLASH_MESSAGES[msgIdx]}{".".repeat(dotCount)}
      </div>
    </div>
  );
}

function AppInner() {
  const { theme: t } = useTheme();
  const [screen,   setScreen]   = useState("lesson"); // "lesson" | "mywords" | "stats"
  const [progress, setProgress] = useState(() => loadProgress());
  const [loading,  setLoading]  = useState(true);   // show loader until words are ready
  const [fading,   setFading]   = useState(false);  // trigger fade-out animation
  const MIN_SPLASH_MS = 1800;                        // minimum time to show the splash

  /* ── Seed / sync words on startup ───────────────────────────────── */
  useEffect(() => {
    const startedAt = Date.now();

    const done = () => {
      // Ensure splash shows for at least MIN_SPLASH_MS so it doesn't flash
      const elapsed  = Date.now() - startedAt;
      const delay    = Math.max(0, MIN_SPLASH_MS - elapsed);
      setTimeout(() => {
        setFading(true);
        setTimeout(() => setLoading(false), 450); // match fadeOut duration
      }, delay);
    };

    const local = loadUserWords();
    syncWordsFromServer().then(server => {
      const sv = server ?? [];
      if (sv.length === 0 && local.length === 0) {
        saveUserWords(getVocabSeed());
      } else if (sv.length > local.length) {
        saveUserWords(sv);
      } else if (local.length > sv.length) {
        saveUserWords(local);
      }
      done();
    }).catch(() => done());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Request push notification permission on first open ─────────── */
  useEffect(() => {
    // Small delay so the permission prompt appears after the splash is gone
    const t = setTimeout(() => requestAndSubscribe().catch(() => {}), 2500);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <style>{GLOBAL_CSS}</style>
      <div className="wg-wrap" style={{ background: t.bgDeep }}>
        {/* Phone shell */}
        <div className="wg-shell" style={{ background: t.bg, position: "relative" }}>
          {/* Loading overlay — sits on top until words are ready */}
          {loading && <LoadingScreen fading={fading}/>}

          {screen === "lesson"  && (
            <LessonScreen
              onGoAddWords={() => setScreen("mywords")}
              onGoStats={() => setScreen("stats")}
              onProgressChange={setProgress}
            />
          )}
          {screen === "mywords" && <MyWordsScreen onBack={() => setScreen("lesson")}/>}
          {screen === "stats"   && <StatsScreen   progress={progress} onBack={() => setScreen("lesson")} onReset={setProgress}/>}
        </div>
      </div>
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppInner/>
    </ThemeProvider>
  );
}
