import { useState, useRef, useEffect } from "react";
import { useTheme } from "../context/ThemeContext";
import { FONT_SERIF } from "../data/themes";
import { shuffle } from "../utils/shuffle";

const TOTAL_SECONDS = 60; // 1 minute

/* ── Stopwatch timer ─────────────────────────────────────────────── */
function CountdownTimer({ totalSeconds, onExpire, frozen }) {
  const { theme: t } = useTheme();
  const [secsLeft, setSecsLeft] = useState(totalSeconds);
  const expiredFired = useRef(false);
  // Always call the LATEST onExpire, not the stale closure version
  const onExpireRef = useRef(onExpire);
  useEffect(() => { onExpireRef.current = onExpire; });

  useEffect(() => {
    if (frozen) return;
    const id = setInterval(() => {
      setSecsLeft(s => {
        if (s <= 1) {
          clearInterval(id);
          if (!expiredFired.current) {
            expiredFired.current = true;
            // Use ref so we always get the freshest handler
            onExpireRef.current();
          }
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [frozen]); // eslint-disable-line react-hooks/exhaustive-deps

  const ratio    = secsLeft / totalSeconds;
  const mins     = Math.floor(secsLeft / 60);
  const secs     = secsLeft % 60;
  const display  = `${mins}:${String(secs).padStart(2, "0")}`;
  const urgent   = secsLeft <= 10;
  const warning  = secsLeft <= 20;
  const barColor = urgent ? t.red  : warning ? t.gold  : t.sage;
  const bgColor  = urgent ? t.redSoft : warning ? t.goldSoft : t.sageSoft;
  const txtColor = urgent ? t.red  : warning ? t.goldDeep : t.sageDeep;

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 10,
      background: bgColor, border: `2px solid ${barColor}`,
      borderRadius: 14, padding: "8px 14px", marginBottom: 10,
      transition: "background 0.4s, border-color 0.4s",
      animation: urgent ? "pulse 0.6s ease-in-out infinite" : "none",
    }}>
      <span style={{ fontSize: 22 }}>⏱</span>
      <span style={{ fontSize: 22, fontWeight: 900, fontFamily: FONT_SERIF, color: txtColor, letterSpacing: 1, flex: 1 }}>
        {display}
      </span>
      <div style={{ width: 80, height: 8, borderRadius: 4, background: `${barColor}33`, overflow: "hidden" }}>
        <div style={{
          width: `${ratio * 100}%`, height: "100%",
          background: barColor, borderRadius: 4,
          transition: "width 0.95s linear, background 0.4s",
        }}/>
      </div>
    </div>
  );
}

/** Flip cards to find word + meaning pairs. 1-minute timer per round. */
export default function MemoryMatchGame({ q, onAnswer }) {
  const { theme: t } = useTheme();

  const [cards] = useState(() => {
    const all = [];
    q.pairs.forEach(({ word, meaning }) => {
      all.push({ id: `${word}_w`, label: word,    match: word, isWord: true  });
      all.push({ id: `${word}_m`, label: meaning, match: word, isWord: false });
    });
    return shuffle(all);
  });

  const [faceUp,  setFaceUp]  = useState(new Set());
  const [matched, setMatched] = useState(new Set());
  const [locked,  setLocked]  = useState(false);
  const [expired, setExpired] = useState(false);
  const [allDone, setAllDone] = useState(false);

  // Ref so the timer always sees the latest matched set (fixes stale closure)
  const matchedRef  = useRef(new Set());
  const answeredRef = useRef(false);

  /* ── Fire onAnswer exactly once ─────────────────────────────────── */
  const finish = (matchedSet) => {
    if (answeredRef.current) return;
    answeredRef.current = true;
    const pairs   = cards.length / 2;
    const found   = matchedSet.size / 2;
    const partial = found / pairs;
    setTimeout(() => onAnswer(partial > 0, { partial }), 500);
  };

  /* ── Timer expiry — reads latest matchedRef ──────────────────────── */
  const handleExpire = () => {
    setExpired(true);
    setLocked(true);
    finish(matchedRef.current); // always fresh value
  };

  const frozen = expired || allDone;

  const flip = (card) => {
    if (locked || frozen || faceUp.has(card.id) || matched.has(card.id)) return;

    const next = new Set(faceUp);
    next.add(card.id);
    setFaceUp(next);

    const open = cards.filter(c => next.has(c.id) && !matched.has(c.id));
    if (open.length < 2) return;

    setLocked(true);
    const [a, b] = open;

    if (a.match === b.match) {
      setTimeout(() => {
        setMatched(prev => {
          const m = new Set(prev);
          m.add(a.id); m.add(b.id);
          matchedRef.current = m; // keep ref in sync
          if (m.size === cards.length) {
            setAllDone(true);
            finish(m);
          }
          return m;
        });
        setFaceUp(new Set());
        setLocked(false);
      }, 500);
    } else {
      setTimeout(() => { setFaceUp(new Set()); setLocked(false); }, 900);
    }
  };

  const pairsFound = matched.size / 2;
  const totalPairs = cards.length / 2;

  return (
    <div style={{ padding: "8px 16px 20px" }}>

      {/* Header */}
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "2px", color: t.inkSoft, marginBottom: 10 }}>
        FLIP & MATCH — FIND WORD + MEANING PAIRS
      </div>

      {/* Timer — always visible at top */}
      <CountdownTimer totalSeconds={TOTAL_SECONDS} onExpire={handleExpire} frozen={frozen}/>

      {/* Time-up banner */}
      {expired && (
        <div style={{
          padding: "10px 16px", borderRadius: 12, textAlign: "center", marginBottom: 10,
          background: t.redSoft, border: `1.5px solid ${t.red}`,
          fontSize: 14, fontWeight: 800, color: t.red, fontFamily: FONT_SERIF,
        }}>
          ⏰ Time's up! — {pairsFound}/{totalPairs} pairs matched
        </div>
      )}

      {/* All matched banner */}
      {allDone && !expired && (
        <div style={{
          padding: "10px 16px", borderRadius: 12, textAlign: "center", marginBottom: 10,
          background: t.sageSoft, border: `1.5px solid ${t.sage}`,
          fontSize: 14, fontWeight: 800, color: t.sageDeep, fontFamily: FONT_SERIF,
        }}>
          🎉 All {totalPairs} pairs matched!
        </div>
      )}

      {/* Card grid */}
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8,
        opacity: frozen ? 0.75 : 1, transition: "opacity 0.3s",
      }}>
        {cards.map(card => {
          const isMatched = matched.has(card.id);
          const isUp      = faceUp.has(card.id) || isMatched;
          return (
            <div
              key={card.id}
              onClick={() => flip(card)}
              style={{ height: 84, perspective: "600px", cursor: (isMatched || frozen) ? "default" : "pointer" }}
            >
              <div style={{
                width: "100%", height: "100%", position: "relative",
                transformStyle: "preserve-3d",
                transition: "transform 0.38s cubic-bezier(.4,0,.2,1)",
                transform: isUp ? "rotateY(180deg)" : "rotateY(0)",
              }}>
                {/* Back */}
                <div style={{
                  position: "absolute", inset: 0,
                  backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden",
                  background: `linear-gradient(135deg, ${t.primary}, ${t.primaryDeep})`,
                  borderRadius: 14,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 22,
                }}>🌸</div>
                {/* Front */}
                <div style={{
                  position: "absolute", inset: 0,
                  backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden",
                  transform: "rotateY(180deg)",
                  background: isMatched ? t.sageSoft : t.card,
                  border: `2px solid ${isMatched ? t.sageDeep : t.primary}`,
                  borderRadius: 14,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  padding: 8, textAlign: "center",
                  fontSize: card.isWord ? 14 : 11,
                  fontWeight: 800,
                  fontFamily: card.isWord ? FONT_SERIF : "inherit",
                  color: isMatched ? t.sageDeep : t.ink,
                  lineHeight: 1.3,
                }}>
                  {card.label}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Progress */}
      <div style={{ textAlign: "center", marginTop: 12, fontSize: 13, color: t.inkFaint }}>
        {pairsFound} / {totalPairs} pairs found
      </div>
    </div>
  );
}
