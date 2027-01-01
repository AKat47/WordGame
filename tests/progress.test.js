import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getUserId, loadProgress, saveProgress, syncFromServer, pushToServer,
  recordGameResult, getGameStat,
} from "../src/utils/progress";
import {
  loadUserWords, saveUserWords, syncWordsFromServer, createShareCode, fetchSharedWords,
} from "../src/utils/userWords";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const jsonRes = (data, status = 200) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(data) });

describe("getUserId", () => {
  it("creates a v4-style UUID once and then reuses it", () => {
    const id = getUserId();
    expect(id).toMatch(UUID_RE);
    expect(getUserId()).toBe(id);
    expect(localStorage.getItem("wordgarden_userId")).toBe(id);
  });
});

describe("loadProgress / saveProgress", () => {
  it("returns defaults when empty or corrupt", () => {
    expect(loadProgress()).toMatchObject({ xp: 0, gems: 0, streak: 0, lastPlayedDate: null, gameStats: {}, history: [] });
    localStorage.setItem("wordgarden_progress", "nope");
    expect(loadProgress().xp).toBe(0);
  });

  it("merges stored data over defaults", () => {
    localStorage.setItem("wordgarden_progress", JSON.stringify({ xp: 42 }));
    expect(loadProgress()).toMatchObject({ xp: 42, gems: 0, history: [] });
  });

  it("writes locally at once and debounces a single PUT to the server", async () => {
    vi.useFakeTimers();
    fetch.mockImplementation(() => jsonRes({}));
    saveProgress({ xp: 1 });
    saveProgress({ xp: 2 });
    expect(JSON.parse(localStorage.getItem("wordgarden_progress"))).toEqual({ xp: 2 });
    expect(fetch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1500);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe(`/api/progress/${getUserId()}`);
    expect(opts).toMatchObject({ method: "PUT", body: JSON.stringify({ xp: 2 }) });
  });
});

describe("server helpers (fetch mocked)", () => {
  it("syncFromServer returns JSON and throws on non-OK", async () => {
    fetch.mockReturnValueOnce(jsonRes({ xp: 9 }));
    await expect(syncFromServer()).resolves.toEqual({ xp: 9 });
    fetch.mockReturnValueOnce(jsonRes(null, 503));
    await expect(syncFromServer()).rejects.toThrow("Server responded 503");
  });

  it("pushToServer PUTs JSON", async () => {
    fetch.mockReturnValueOnce(jsonRes({}));
    await pushToServer({ xp: 3 });
    expect(fetch.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/json" });
  });
});

describe("recordGameResult", () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })();
  const base = { xp: 100, gems: 2, streak: 3, lastPlayedDate: null, gameStats: {}, history: [] };

  it("adds xp, awards a gem per 20 xp and records history and per-game stats", () => {
    const out = recordGameResult(base, "spell", { xp: 50, accuracy: 80, words: 5 });
    expect(out.xp).toBe(150);
    expect(out.gems).toBe(4);
    expect(out.lastPlayedDate).toBe(today);
    expect(out.history).toEqual([{ date: today, type: "spell", xp: 50, accuracy: 80, correct: 4, total: 5 }]);
    expect(out.gameStats.spell).toEqual({ played: 1, bestAccuracy: 80, totalCorrect: 4, totalQuestions: 5 });
    expect(base.xp).toBe(100); // pure
  });

  it("accumulates stats and keeps the best accuracy", () => {
    let p = recordGameResult(base, "hangman", { xp: 20, accuracy: 100, words: 5 });
    p = recordGameResult(p, "hangman", { xp: 20, accuracy: 40, words: 5 });
    expect(getGameStat(p, "hangman")).toEqual({ played: 2, bestAccuracy: 100, totalCorrect: 7, totalQuestions: 10 });
  });

  it("streak: resets to 1 after a gap, increments after yesterday, unchanged on same day", () => {
    expect(recordGameResult({ ...base, lastPlayedDate: "2000-01-01" }, "x", { xp: 0, accuracy: 0, words: 1 }).streak).toBe(1);
    expect(recordGameResult({ ...base, lastPlayedDate: yesterday }, "x", { xp: 0, accuracy: 0, words: 1 }).streak).toBe(4);
    expect(recordGameResult({ ...base, lastPlayedDate: today }, "x", { xp: 0, accuracy: 0, words: 1 }).streak).toBe(3);
  });

  it("keeps at most 365 history entries", () => {
    const history = Array.from({ length: 365 }, (_, i) => ({ date: "old", i }));
    const out = recordGameResult({ ...base, history }, "x", { xp: 0, accuracy: 0, words: 1 });
    expect(out.history).toHaveLength(365);
    expect(out.history[0].i).toBe(1);
    expect(out.history.at(-1).type).toBe("x");
  });

  it("getGameStat returns a zeroed default for unknown types", () => {
    expect(getGameStat(base, "nope")).toEqual({ played: 0, bestAccuracy: 0, totalCorrect: 0, totalQuestions: 0 });
  });
});

describe("userWords", () => {
  beforeEach(() => fetch.mockImplementation(() => jsonRes({})));

  it("loads [] by default and round-trips saved words", () => {
    expect(loadUserWords()).toEqual([]);
    vi.useFakeTimers();
    saveUserWords([{ word: "zest" }]);
    expect(loadUserWords()).toEqual([{ word: "zest" }]);
  });

  it("debounces the remote PUT", async () => {
    vi.useFakeTimers();
    saveUserWords([{ word: "a" }]);
    saveUserWords([{ word: "b" }]);
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(`/api/words/${getUserId()}`);
    expect(fetch.mock.calls[0][1].body).toBe(JSON.stringify([{ word: "b" }]));
  });

  it("syncWordsFromServer throws on error", async () => {
    fetch.mockReturnValueOnce(jsonRes(null, 500));
    await expect(syncWordsFromServer()).rejects.toThrow("Server responded 500");
  });

  it("createShareCode POSTs words and owner name", async () => {
    fetch.mockReturnValueOnce(jsonRes({ code: "ABC123" }));
    await expect(createShareCode([{ word: "a" }], "Pia")).resolves.toEqual({ code: "ABC123" });
    expect(fetch).toHaveBeenCalledWith("/api/share", expect.objectContaining({
      method: "POST", body: JSON.stringify({ words: [{ word: "a" }], ownerName: "Pia" }),
    }));
  });

  it("fetchSharedWords normalises the code and maps 404/410 to friendly errors", async () => {
    fetch.mockReturnValueOnce(jsonRes({ count: 1 }));
    await fetchSharedWords(" abc123 ");
    expect(fetch).toHaveBeenLastCalledWith("/api/share/ABC123");

    fetch.mockReturnValueOnce(jsonRes(null, 404));
    await expect(fetchSharedWords("x")).rejects.toThrow(/Code not found/);
    fetch.mockReturnValueOnce(jsonRes(null, 410));
    await expect(fetchSharedWords("x")).rejects.toThrow(/expired/);
  });
});

describe("sanitizeSharedWords / fetchSharedWords (untrusted share data)", () => {
  it("drops malformed entries and coerces fields to bounded strings", async () => {
    const { sanitizeSharedWords } = await import("../src/utils/userWords");
    expect(sanitizeSharedWords("nope")).toEqual([]);
    expect(sanitizeSharedWords([
      { word: { evil: 1 } }, null, { word: "  " },
      { word: "zest", meaning: 7, sentence: "s", image: "🍋", extra: "x" },
    ])).toEqual([{ word: "zest", meaning: "", sentence: "s", image: "🍋" }]);
    expect(sanitizeSharedWords([{ word: "a".repeat(500) }])[0].word).toHaveLength(100);
  });

  it("returns sanitised words with an honest count", async () => {
    fetch.mockReturnValueOnce(jsonRes({ words: [{ word: "ok", meaning: "m" }, { word: 5 }], count: 2, ownerName: { x: 1 } }));
    const data = await fetchSharedWords("ABC234");
    expect(data.count).toBe(1);
    expect(data.words).toEqual([{ word: "ok", meaning: "m", sentence: "", image: "📖" }]);
    expect(data.ownerName).toBe("");
  });
});
