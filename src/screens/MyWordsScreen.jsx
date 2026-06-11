import { useState, useEffect } from "react";
import { useTheme } from "../context/ThemeContext";
import { FONT_SERIF, FONT_SANS } from "../data/themes";
import Icon from "../components/Icon";
import BigButton from "../components/BigButton";
import { fetchAllDefinitions, fetchDefinition } from "../utils/ai";
import {
  loadUserWords,
  saveUserWords,
  syncWordsFromServer,
  createShareCode,
  fetchSharedWords,
} from "../utils/userWords";

/* ─── Only show user-added words here ───────────────────────────── */
function getAllWords() {
  return loadUserWords();
}

/* ─── Free Dictionary API: fetch definition ──────────────────────── */
async function fetchMeaning(word) {
  return fetchDefinition(word);
}

/* ─── Input field ────────────────────────────────────────────────── */
function Field({ label, value, onChange, placeholder, multiline, rightLabel, onRightLabel, disabled }) {
  const { theme: t } = useTheme();
  const [focused, setFocused] = useState(false);
  const border = focused ? t.primary : t.line;
  const commonStyle = {
    width: "100%", padding: "12px 14px",
    border: `2px solid ${border}`, borderRadius: 10,
    background: t.bg, color: t.ink,
    fontSize: 16, fontFamily: FONT_SANS,
    outline: "none", resize: "none",
    transition: "border-color 150ms",
    opacity: disabled ? 0.6 : 1,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: t.inkSoft, letterSpacing: "1.5px" }}>
          {label}
        </div>
        {rightLabel && (
          <div onClick={onRightLabel} style={{
            fontSize: 12, fontWeight: 800, color: t.primary,
            letterSpacing: "1px", cursor: "pointer",
            display: "flex", alignItems: "center", gap: 4,
          }}>
            <span style={{ fontSize: 14 }}>✦</span> {rightLabel}
          </div>
        )}
      </div>
      {multiline ? (
        <textarea
          rows={3}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{ ...commonStyle, lineHeight: 1.5 }}
        />
      ) : (
        <input
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={commonStyle}
        />
      )}
    </div>
  );
}

/* ─── Meanings picker ────────────────────────────────────────────── */
function MeaningsPicker({ groups, onPick, onClose, theme: t }) {
  const POS_LABEL = { noun:"noun", verb:"verb", adjective:"adj.", adverb:"adv.", other:"other" };
  return (
    <div style={{
      marginTop: 8, border: `1.5px solid ${t.primary}`,
      borderRadius: 12, overflow: "hidden", background: t.bg,
    }}>
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "center",
        padding: "8px 12px", background: t.primarySoft,
        fontSize: 11, fontWeight: 800, color: t.primaryDeep, letterSpacing: "1px",
      }}>
        TAP A MEANING TO USE IT
        <span onClick={onClose} style={{ cursor: "pointer", fontSize: 16, color: t.inkFaint }}>×</span>
      </div>
      <div style={{ maxHeight: 260, overflow: "auto" }}>
        {groups.map(({ partOfSpeech, definitions }) => (
          <div key={partOfSpeech}>
            <div style={{
              padding: "6px 12px 2px",
              fontSize: 10, fontWeight: 800, color: t.inkFaint,
              letterSpacing: "1.5px", textTransform: "uppercase",
              background: t.card,
            }}>
              {POS_LABEL[partOfSpeech] ?? partOfSpeech}
            </div>
            {definitions.map((def, i) => (
              <div
                key={i}
                onClick={() => onPick(def)}
                style={{
                  padding: "10px 14px",
                  borderTop: `1px solid ${t.line}`,
                  fontSize: 14, color: t.ink, lineHeight: 1.45,
                  cursor: "pointer",
                  transition: "background 120ms",
                }}
                onMouseEnter={e => e.currentTarget.style.background = t.primarySoft}
                onMouseLeave={e => e.currentTarget.style.background = ""}
              >
                {def}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Add Word bottom sheet ──────────────────────────────────────── */
function AddWordSheet({ onAdd, onCancel }) {
  const { theme: t } = useTheme();
  const [word, setWord]           = useState("");
  const [meaning, setMeaning]     = useState("");
  const [example, setExample]     = useState("");
  const [emoji, setEmoji]         = useState("");
  const [filling, setFilling]     = useState(false);
  const [fillError, setFillError] = useState("");
  const [groups, setGroups]       = useState(null); // meanings picker

  const handleAiFill = async () => {
    const trimmed = word.trim();
    if (!trimmed) { setFillError("Type a word first!"); return; }
    setFilling(true);
    setFillError("");
    setGroups(null);
    try {
      const allGroups = await fetchAllDefinitions(trimmed);
      const total = allGroups.reduce((s, g) => s + g.definitions.length, 0);
      if (total === 1) {
        // Only one meaning — fill directly, no picker needed
        setMeaning(allGroups[0].definitions[0]);
      } else {
        setGroups(allGroups);
      }
    } catch {
      setFillError("Couldn't fetch definitions — check your connection.");
    } finally {
      setFilling(false);
    }
  };

  const canAdd = word.trim() && meaning.trim();

  return (
    <>
      {/* Backdrop */}
      <div onClick={onCancel} style={{
        position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 10,
      }}/>

      {/* Sheet */}
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0,
        background: t.card,
        borderRadius: "20px 20px 0 0",
        padding: "0 20px 32px",
        zIndex: 11,
        boxShadow: "0 -8px 32px rgba(0,0,0,0.18)",
        animation: "slideUp 280ms cubic-bezier(.2,1,.3,1)",
      }}>
        {/* Handle */}
        <div style={{ display: "flex", justifyContent: "center", padding: "12px 0 4px" }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: t.line }}/>
        </div>

        <div style={{ fontSize: 22, fontWeight: 800, color: t.ink, fontFamily: FONT_SERIF, marginBottom: 20, marginTop: 8 }}>
          Add a new word
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Field
            label="WORD"
            value={word}
            onChange={v => { setWord(v); setFillError(""); }}
            placeholder=""
          />

          <Field
            label="MEANING"
            value={meaning}
            onChange={setMeaning}
            placeholder=""
            multiline
            rightLabel={filling ? "Fetching…" : "AI FILL"}
            onRightLabel={handleAiFill}
            disabled={filling}
          />

          {fillError && (
            <div style={{ fontSize: 12, color: t.red, marginTop: -8 }}>{fillError}</div>
          )}

          {groups && (
            <MeaningsPicker
              groups={groups}
              theme={t}
              onPick={def => { setMeaning(def); setGroups(null); }}
              onClose={() => setGroups(null)}
            />
          )}

          <Field
            label="EXAMPLE (optional)"
            value={example}
            onChange={setExample}
            placeholder="A sentence using this word…"
            multiline
          />

          {/* Emoji picker */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: t.inkSoft, letterSpacing: "1.5px" }}>
              PICTURE EMOJI (optional)
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <input
                value={emoji}
                onChange={e => setEmoji(e.target.value)}
                placeholder="e.g. 🌟"
                maxLength={4}
                style={{
                  width: 70, padding: "10px 12px",
                  border: `2px solid ${t.line}`, borderRadius: 10,
                  background: t.bg, color: t.ink,
                  fontSize: 24, textAlign: "center",
                  outline: "none", fontFamily: FONT_SANS,
                }}
              />
              <div style={{ fontSize: 12, color: t.inkSoft, lineHeight: 1.4 }}>
                Optional visual hint for the word.<br/>
                Tap and paste any emoji 🎉
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 22 }}>
          <BigButton ghost onClick={onCancel} style={{ flex: 1 }}>Cancel</BigButton>
          <BigButton
            onClick={() => canAdd && onAdd({ word: word.trim(), meaning: meaning.trim(), sentence: example.trim(), image: emoji.trim() || "📖" })}
            disabled={!canAdd}
            style={{ flex: 1 }}
          >
            Add Word
          </BigButton>
        </div>
      </div>
    </>
  );
}

/* ─── Word card ──────────────────────────────────────────────────── */
function WordCard({ w, onRemove }) {
  const { theme: t } = useTheme();
  return (
    <div style={{
      background: t.card,
      border: `1.5px solid ${t.line}`,
      borderRadius: 14, padding: "14px 16px",
      position: "relative",
    }}>
      <div style={{ fontWeight: 800, fontSize: 17, color: t.ink, fontFamily: FONT_SERIF }}>{w.word}</div>
      <div style={{ fontSize: 13, color: t.inkSoft, marginTop: 2 }}>{w.meaning}</div>
      {w.sentence && (
        <div style={{ fontSize: 12, color: t.inkFaint, fontStyle: "italic", marginTop: 4, fontFamily: FONT_SERIF }}>
          "{w.sentence}"
        </div>
      )}
      <div
        onClick={() => onRemove(w.word)}
        style={{
          position: "absolute", top: 12, right: 12,
          width: 24, height: 24, display: "flex",
          alignItems: "center", justifyContent: "center",
          cursor: "pointer", color: t.inkFaint,
          fontSize: 16, fontWeight: 700,
        }}
      >
        ×
      </div>
    </div>
  );
}

/* ─── Share sheet ────────────────────────────────────────────────── */
function ShareSheet({ words, onClose }) {
  const { theme: t } = useTheme();
  const [code,    setCode]    = useState(null);
  const [loading, setLoading] = useState(false);
  const [err,     setErr]     = useState("");
  const [copied,  setCopied]  = useState(false);

  const generate = async () => {
    setLoading(true); setErr("");
    try {
      const res = await createShareCode(words);
      setCode(res.code);
    } catch (e) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const copy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const nativeShare = () => {
    if (navigator.share) {
      navigator.share({
        title: "Word Garden Dictionary",
        text: `Join me on Word Garden! Use my dictionary code: ${code}`,
      }).catch(() => {});
    }
  };

  return (
    <>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 10 }}/>
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0,
        background: t.card, borderRadius: "20px 20px 0 0",
        padding: "0 20px 36px", zIndex: 11,
        boxShadow: "0 -8px 32px rgba(0,0,0,0.18)",
        animation: "slideUp 280ms cubic-bezier(.2,1,.3,1)",
      }}>
        <div style={{ display: "flex", justifyContent: "center", padding: "12px 0 4px" }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: t.line }}/>
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: t.ink, fontFamily: FONT_SERIF, marginBottom: 6, marginTop: 8 }}>
          Share Dictionary 📤
        </div>
        <div style={{ fontSize: 13, color: t.inkSoft, marginBottom: 20 }}>
          Generate a 6-letter code. Anyone who enters it gets a copy of your {words.length} words.
          Code expires in 7 days.
        </div>

        {!code ? (
          <>
            {err && <div style={{ fontSize: 13, color: t.red, marginBottom: 12 }}>{err}</div>}
            <BigButton onClick={generate} disabled={loading} style={{ width: "100%" }}>
              {loading ? "Generating…" : "Generate Code"}
            </BigButton>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Big code display */}
            <div style={{
              background: t.primarySoft, border: `2px solid ${t.primary}`,
              borderRadius: 16, padding: "18px 0", textAlign: "center",
            }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: t.inkSoft, letterSpacing: "2px", marginBottom: 8 }}>
                YOUR SHARE CODE
              </div>
              <div style={{
                fontSize: 38, fontWeight: 900, fontFamily: FONT_SERIF,
                color: t.primary, letterSpacing: 8,
              }}>
                {code}
              </div>
            </div>

            {/* Action buttons */}
            <div style={{ display: "flex", gap: 10 }}>
              <BigButton ghost onClick={copy} style={{ flex: 1 }}>
                {copied ? "✓ Copied!" : "Copy Code"}
              </BigButton>
              {"share" in navigator && (
                <BigButton onClick={nativeShare} style={{ flex: 1 }}>Share</BigButton>
              )}
            </div>
            <BigButton ghost onClick={onClose} style={{ width: "100%" }}>Done</BigButton>
          </div>
        )}
      </div>
    </>
  );
}

/* ─── Import sheet ───────────────────────────────────────────────── */
function ImportSheet({ onImport, onClose }) {
  const { theme: t } = useTheme();
  const [code,     setCode]     = useState("");
  const [preview,  setPreview]  = useState(null); // { words, ownerName, count }
  const [loading,  setLoading]  = useState(false);
  const [err,      setErr]      = useState("");

  const lookup = async () => {
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length < 4) { setErr("Enter the full code"); return; }
    setLoading(true); setErr("");
    try {
      const data = await fetchSharedWords(trimmed);
      setPreview(data);
    } catch (e) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const confirmImport = () => {
    onImport(preview.words);
    onClose();
  };

  return (
    <>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 10 }}/>
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0,
        background: t.card, borderRadius: "20px 20px 0 0",
        padding: "0 20px 36px", zIndex: 11,
        boxShadow: "0 -8px 32px rgba(0,0,0,0.18)",
        animation: "slideUp 280ms cubic-bezier(.2,1,.3,1)",
        maxHeight: "85vh", overflowY: "auto",
      }}>
        <div style={{ display: "flex", justifyContent: "center", padding: "12px 0 4px" }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: t.line }}/>
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: t.ink, fontFamily: FONT_SERIF, marginBottom: 6, marginTop: 8 }}>
          Import Dictionary 📥
        </div>
        <div style={{ fontSize: 13, color: t.inkSoft, marginBottom: 20 }}>
          Enter a 6-letter code shared by a friend to add their words to your bank.
        </div>

        {!preview ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <input
              value={code}
              onChange={e => { setCode(e.target.value.toUpperCase()); setErr(""); }}
              placeholder="e.g. ROSE42"
              maxLength={6}
              style={{
                width: "100%", padding: "16px", textAlign: "center",
                fontSize: 28, fontWeight: 900, fontFamily: FONT_SERIF,
                letterSpacing: 8, border: `2px solid ${t.primary}`,
                borderRadius: 14, background: t.bg, color: t.ink,
                outline: "none",
              }}
            />
            {err && <div style={{ fontSize: 13, color: t.red }}>{err}</div>}
            <div style={{ display: "flex", gap: 10 }}>
              <BigButton ghost onClick={onClose} style={{ flex: 1 }}>Cancel</BigButton>
              <BigButton onClick={lookup} disabled={loading || code.trim().length < 4} style={{ flex: 1 }}>
                {loading ? "Looking up…" : "Find"}
              </BigButton>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Preview */}
            <div style={{
              background: t.sageSoft, border: `1.5px solid ${t.sage}`,
              borderRadius: 14, padding: "14px 16px",
            }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: t.sageDeep }}>
                {preview.ownerName ? `${preview.ownerName}'s dictionary` : "Shared dictionary"} — {preview.count} words
              </div>
              <div style={{ fontSize: 12, color: t.inkSoft, marginTop: 4 }}>
                New words will be added to your bank. Duplicates are skipped.
              </div>
            </div>

            {/* Word preview list */}
            <div style={{ maxHeight: 220, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
              {preview.words.slice(0, 10).map((w, i) => (
                <div key={i} style={{
                  background: t.card, border: `1px solid ${t.line}`,
                  borderRadius: 10, padding: "10px 14px",
                }}>
                  <span style={{ fontWeight: 800, color: t.ink, fontFamily: FONT_SERIF }}>{w.word}</span>
                  <span style={{ color: t.inkSoft, fontSize: 12, marginLeft: 8 }}>{w.meaning}</span>
                </div>
              ))}
              {preview.words.length > 10 && (
                <div style={{ textAlign: "center", fontSize: 12, color: t.inkFaint }}>
                  + {preview.words.length - 10} more words
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <BigButton ghost onClick={() => setPreview(null)} style={{ flex: 1 }}>Back</BigButton>
              <BigButton onClick={confirmImport} style={{ flex: 1 }}>Import All</BigButton>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/* ─── Main screen ────────────────────────────────────────────────── */
export default function MyWordsScreen({ onBack }) {
  const { theme: t } = useTheme();
  const [words,      setWords]      = useState(getAllWords);
  const [search,     setSearch]     = useState("");
  const [showAdd,    setShowAdd]    = useState(false);
  const [showShare,  setShowShare]  = useState(false);
  const [showImport, setShowImport] = useState(false);

  // Refresh local state from localStorage when screen mounts
  useEffect(() => { setWords(loadUserWords()); }, []);

  const filtered = words.filter(w =>
    w.word.toLowerCase().includes(search.toLowerCase()) ||
    w.meaning.toLowerCase().includes(search.toLowerCase())
  );

  const handleAdd = (newWord) => {
    const updated = [newWord, ...loadUserWords()];
    saveUserWords(updated);
    setWords(ws => [newWord, ...ws]);
    setShowAdd(false);
  };

  const handleImport = (incoming) => {
    const current   = loadUserWords();
    const existingSet = new Set(current.map(w => w.word.toLowerCase()));
    const fresh     = incoming.filter(w => !existingSet.has(w.word.toLowerCase()));
    const updated   = [...fresh, ...current];
    saveUserWords(updated);
    setWords(updated);
  };

  const handleRemove = (wordStr) => {
    // Only allow removing user-added words (not built-in vocab)
    const updatedUser = loadUserWords().filter(w => w.word !== wordStr);
    saveUserWords(updatedUser);
    setWords(ws => ws.filter(w => w.word !== wordStr));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: t.bg, fontFamily: FONT_SANS, position: "relative" }}>

      {/* Header */}
      <div style={{
        display: "flex", alignItems: "center", gap: 10,
        padding: "14px 16px 10px",
        borderBottom: `1px solid ${t.line}`,
        background: t.bg,
      }}>
        <div onClick={onBack} style={{ cursor: "pointer", display: "flex", alignItems: "center" }}>
          <Icon name="chevronLeft" size={26} color={t.ink}/>
        </div>
        <div style={{ flex: 1, fontSize: 22, fontWeight: 800, color: t.ink, fontFamily: FONT_SERIF }}>
          My Words
        </div>
        {/* Share / Import buttons */}
        <div style={{ display: "flex", gap: 6 }}>
          <div onClick={() => setShowImport(true)} style={{
            background: t.card, color: t.ink,
            padding: "8px 11px", borderRadius: 10,
            fontWeight: 800, fontSize: 13,
            cursor: "pointer", border: `1.5px solid ${t.line}`,
            boxShadow: `0 2px 0 ${t.line}`,
          }} title="Import dictionary">📥</div>
          <div onClick={() => setShowShare(true)} style={{
            background: t.card, color: t.ink,
            padding: "8px 11px", borderRadius: 10,
            fontWeight: 800, fontSize: 13,
            cursor: "pointer", border: `1.5px solid ${t.line}`,
            boxShadow: `0 2px 0 ${t.line}`,
          }} title="Share dictionary">📤</div>
          <div onClick={() => setShowAdd(true)} style={{
            background: t.primary, color: "#fff",
            padding: "8px 14px", borderRadius: 10,
            fontWeight: 800, fontSize: 13,
            cursor: "pointer", boxShadow: `0 3px 0 ${t.primaryDeep}`,
          }}>+ ADD</div>
        </div>
      </div>

      {/* Search bar */}
      <div style={{ padding: "12px 16px 8px" }}>
        <div style={{ position: "relative" }}>
          <Icon name="search" size={18} color={t.inkFaint}
            style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }}
          />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search words…"
            style={{
              width: "100%", padding: "11px 14px 11px 38px",
              border: `1.5px solid ${t.line}`, borderRadius: 12,
              background: t.card, color: t.ink,
              fontSize: 15, fontFamily: FONT_SANS, outline: "none",
            }}
          />
        </div>
      </div>

      {/* Word list */}
      <div style={{ flex: 1, overflow: "auto", padding: "4px 16px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
        {filtered.length === 0 && (
          <div style={{ textAlign: "center", color: t.inkFaint, padding: "40px 0", fontStyle: "italic", fontFamily: FONT_SERIF }}>
            No words found.
          </div>
        )}
        {filtered.map((w, i) => (
          <WordCard key={w.word + i} w={w} onRemove={handleRemove}/>
        ))}
      </div>

      {/* Bottom sheet overlays */}
      {showAdd    && <AddWordSheet  onAdd={handleAdd}       onCancel={() => setShowAdd(false)}/>}
      {showShare  && <ShareSheet   words={words}            onClose={() => setShowShare(false)}/>}
      {showImport && <ImportSheet  onImport={handleImport}  onClose={() => setShowImport(false)}/>}
    </div>
  );
}
