import { useState, useRef, useEffect } from "react";
import { useTheme } from "../context/ThemeContext";
import { FONT_SERIF } from "../data/themes";

const TOTAL_SECONDS = 120; // 2 minutes

/* ── Stopwatch timer ─────────────────────────────────────────────── */
function CountdownTimer({ totalSeconds, onExpire, frozen }) {
  const { theme: t } = useTheme();
  const [secsLeft, setSecsLeft] = useState(totalSeconds);
  const expiredFired = useRef(false);
  // Always call the LATEST onExpire — prevents stale-closure scoring bugs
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
            onExpireRef.current();
          }
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [frozen]); // eslint-disable-line react-hooks/exhaustive-deps

  const ratio   = secsLeft / totalSeconds;
  const mins    = Math.floor(secsLeft / 60);
  const secs    = secsLeft % 60;
  const display = `${mins}:${String(secs).padStart(2, "0")}`;
  const urgent  = secsLeft <= 15;
  const warning = secsLeft <= 40;
  const barColor = urgent ? t.red : warning ? t.gold : t.sage;
  const bgColor  = urgent ? t.redSoft : warning ? t.goldSoft : t.sageSoft;
  const txtColor = urgent ? t.red : warning ? t.goldDeep : t.sageDeep;

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 10,
      background: bgColor,
      border: `2px solid ${barColor}`,
      borderRadius: 14, padding: "8px 14px",
      marginBottom: 6,
      transition: "background 0.4s, border-color 0.4s",
      animation: urgent ? "pulse 0.6s ease-in-out infinite" : "none",
    }}>
      {/* Stopwatch icon */}
      <span style={{ fontSize: 22 }}>⏱</span>
      {/* Big time display */}
      <span style={{
        fontSize: 22, fontWeight: 900, fontFamily: FONT_SERIF,
        color: txtColor, letterSpacing: 1, flex: 1,
      }}>
        {display}
      </span>
      {/* Progress bar */}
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

/**
 * Word Hunt: find hidden words in a letter grid.
 * Timer: 2 minutes. Score is proportional to words found.
 */
export default function WordHuntGame({ q, onAnswer }) {
  const { theme: t } = useTheme();
  const { grid, targetWords } = q;
  const ROWS = grid.length;
  const COLS = grid[0].length;

  const [foundWords, setFoundWords] = useState([]);
  const [foundCells, setFoundCells] = useState([]);
  const [selecting,  setSelecting]  = useState(false);
  const [selection,  setSelection]  = useState([]);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [expired,    setExpired]    = useState(false);
  const [done,       setDone]       = useState(false); // all found before timer
  const gridRef    = useRef(null);
  const answeredRef = useRef(false);

  const COLORS = [t.primary, t.gold, t.pink, t.sage, t.lavender, t.sky];

  /* ── Fire onAnswer exactly once ─────────────────────────────────── */
  const finish = (foundCount) => {
    if (answeredRef.current) return;
    answeredRef.current = true;
    const partial = foundCount / targetWords.length;
    setTimeout(() => onAnswer(partial > 0, { partial }), 600);
  };

  /* ── Timer expiry ────────────────────────────────────────────────── */
  const handleExpire = () => {
    setExpired(true);
    finish(foundWords.length);
  };

  /* ── Pointer helpers ─────────────────────────────────────────────── */
  const cellFromPoint = (clientX, clientY) => {
    if (!gridRef.current) return null;
    const rect  = gridRef.current.getBoundingClientRect();
    const cellW = rect.width  / COLS;
    const cellH = rect.height / ROWS;
    const c = Math.floor((clientX - rect.left) / cellW);
    const r = Math.floor((clientY - rect.top)  / cellH);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    return { r, c };
  };

  const extendSelection = (cell) => {
    if (!cell) return;
    if (selection.length === 0) { setSelection([cell]); return; }
    const first = selection[0];
    const dr = Math.sign(cell.r - first.r);
    const dc = Math.sign(cell.c - first.c);
    const dRow = cell.r - first.r;
    const dCol = cell.c - first.c;
    const isHoriz = dRow === 0;
    const isVert  = dCol === 0;
    const isDiag  = Math.abs(dRow) === Math.abs(dCol);
    if (!isHoriz && !isVert && !isDiag) return;
    const steps = Math.max(Math.abs(dRow), Math.abs(dCol));
    const path  = [];
    for (let i = 0; i <= steps; i++)
      path.push({ r: first.r + dr * i, c: first.c + dc * i });
    setSelection(path);
  };

  const finalizeSelection = () => {
    setSelecting(false);
    if (selection.length < 2) { setSelection([]); return; }
    const word    = selection.map(({ r, c }) => grid[r][c]).join("");
    const wordRev = word.split("").reverse().join("");
    const found   = targetWords.find(
      w => !foundWords.includes(w) && (w.toUpperCase() === word || w.toUpperCase() === wordRev)
    );
    if (found) {
      const color    = COLORS[foundWords.length % COLORS.length];
      const nextFound = [...foundWords, found];
      setFoundWords(nextFound);
      setFoundCells(prev => [...prev, ...selection.map(cell => ({ ...cell, color }))]);
      setSelection([]);
      if (nextFound.length === targetWords.length) {
        setDone(true);
        finish(nextFound.length);
      }
    } else {
      setWrongFlash(true);
      setTimeout(() => { setWrongFlash(false); setSelection([]); }, 500);
    }
  };

  const frozen = expired || done;

  const onPointerDown = (e) => {
    if (frozen) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const cell = cellFromPoint(e.clientX, e.clientY);
    setSelecting(true);
    setSelection(cell ? [cell] : []);
  };
  const onPointerMove = (e) => { if (!selecting || frozen) return; extendSelection(cellFromPoint(e.clientX, e.clientY)); };
  const onPointerUp   = () => { if (!frozen) finalizeSelection(); };

  const cellColor = (r, c) => {
    const f = foundCells.find(fc => fc.r === r && fc.c === c);
    if (f) return f.color;
    if (wrongFlash && selection.some(s => s.r === r && s.c === c)) return t.red;
    if (selecting && selection.some(s => s.r === r && s.c === c)) return t.primary;
    return null;
  };

  const inSelection = (r, c) => selecting && selection.some(s => s.r === r && s.c === c);

  return (
    <div style={{ padding: "8px 16px 20px", display: "flex", flexDirection: "column", gap: 10 }}>

      {/* Header + timer */}
      <div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "2px", color: t.inkSoft, marginBottom: 8 }}>
          FIND THE HIDDEN WORDS — DRAG TO SELECT
        </div>
        <CountdownTimer totalSeconds={TOTAL_SECONDS} onExpire={handleExpire} frozen={frozen}/>
      </div>

      {/* Time-up banner */}
      {expired && (
        <div style={{
          padding: "10px 16px", borderRadius: 12, textAlign: "center",
          background: t.redSoft, border: `1.5px solid ${t.red}`,
          fontSize: 14, fontWeight: 800, color: t.red, fontFamily: FONT_SERIF,
        }}>
          ⏰ Time's up! — {foundWords.length}/{targetWords.length} words found
        </div>
      )}

      {/* All-found banner */}
      {done && !expired && (
        <div style={{
          padding: "10px 16px", borderRadius: 12, textAlign: "center",
          background: t.sageSoft, border: `1.5px solid ${t.sage}`,
          fontSize: 14, fontWeight: 800, color: t.sageDeep, fontFamily: FONT_SERIF,
        }}>
          🎉 All {targetWords.length} words found!
        </div>
      )}

      {/* Grid */}
      <div
        ref={gridRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${COLS}, 1fr)`,
          gap: 3,
          userSelect: "none",
          touchAction: "none",
          borderRadius: 12,
          overflow: "hidden",
          border: `1.5px solid ${t.line}`,
          background: t.card,
          padding: 4,
          opacity: frozen ? 0.7 : 1,
          transition: "opacity 0.3s",
        }}
      >
        {grid.map((row, r) =>
          row.map((letter, c) => {
            const bg     = cellColor(r, c);
            const active = inSelection(r, c);
            return (
              <div key={`${r}-${c}`} style={{
                aspectRatio: "1",
                display: "flex", alignItems: "center", justifyContent: "center",
                borderRadius: 6,
                background: bg ? (bg + "33") : "transparent",
                border: `2px solid ${bg || "transparent"}`,
                fontSize: 14, fontWeight: 800,
                color: bg ? bg : t.ink,
                transition: "background 120ms, border-color 120ms, color 120ms",
                fontFamily: FONT_SERIF,
                transform: active ? "scale(1.1)" : "scale(1)",
              }}>
                {letter}
              </div>
            );
          })
        )}
      </div>

      {/* Word list */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {targetWords.map((word) => {
          const found = foundWords.includes(word);
          const color = found ? COLORS[foundWords.indexOf(word) % COLORS.length] : t.inkSoft;
          return (
            <div key={word} style={{
              padding: "6px 14px", borderRadius: 20,
              background: found ? (color + "22") : t.card,
              border: `2px solid ${found ? color : t.line}`,
              fontSize: 13, fontWeight: 800, color,
              textDecoration: found ? "line-through" : "none",
              fontFamily: FONT_SERIF,
            }}>
              {found ? "✓ " : ""}{word}
            </div>
          );
        })}
      </div>
    </div>
  );
}
