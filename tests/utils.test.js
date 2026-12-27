import { describe, it, expect, vi } from "vitest";
import { shuffle } from "../src/utils/shuffle";
import { shade } from "../src/utils/color";
import { getRecentWords, addRecentWords, clearRecentWords } from "../src/utils/recentWords";
import { splitSentence, fetchAllDefinitions, fetchDefinition } from "../src/utils/ai";

describe("shuffle", () => {
  it("returns a new array with the same elements and leaves the input untouched", () => {
    const input = [1, 2, 3, 4, 5, 6];
    const out = shuffle(input);
    expect(out).not.toBe(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("handles empty and single-item arrays", () => {
    expect(shuffle([])).toEqual([]);
    expect(shuffle(["a"])).toEqual(["a"]);
  });

  it("uses Math.random to permute (deterministic when random is mocked)", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    // With random=0 every swap is with index 0: [1,2,3] -> [2,3,1]
    expect(shuffle([1, 2, 3])).toEqual([2, 3, 1]);
  });
});

describe("shade", () => {
  it("darkens each channel by the default amount", () => {
    expect(shade("#646464")).toBe("#4b4b4b");
  });
  it("lightens with a positive amount", () => {
    expect(shade("#000000", 16)).toBe("#101010");
  });
  it("clamps channels to 0..255", () => {
    expect(shade("#0a0a0a", -50)).toBe("#000000");
    expect(shade("#f0f0f0", 50)).toBe("#ffffff");
  });
});

describe("recentWords", () => {
  it("returns [] when nothing is stored or storage is corrupt", () => {
    expect(getRecentWords()).toEqual([]);
    localStorage.setItem("wordgarden_recent_words", "{not json");
    expect(getRecentWords()).toEqual([]);
  });

  it("prepends lowercased words and de-duplicates", () => {
    addRecentWords(["Alpha", "beta"]);
    addRecentWords(["gamma", "ALPHA"]);
    expect(getRecentWords()).toEqual(["gamma", "alpha", "beta"]);
  });

  it("caps the list at 25 entries, keeping the newest", () => {
    addRecentWords(Array.from({ length: 30 }, (_, i) => `w${i}`));
    const recent = getRecentWords();
    expect(recent).toHaveLength(25);
    expect(recent[0]).toBe("w0");
  });

  it("ignores empty input and can be cleared", () => {
    addRecentWords([]);
    addRecentWords(undefined);
    expect(getRecentWords()).toEqual([]);
    addRecentWords(["x"]);
    clearRecentWords();
    expect(getRecentWords()).toEqual([]);
  });
});

describe("splitSentence", () => {
  it("splits around the first case-insensitive match", () => {
    expect(splitSentence("The Benevolent king smiled.", "benevolent")).toEqual({
      before: "The ",
      after: " king smiled.",
    });
  });
  it("puts the blank at the end when the word is missing", () => {
    expect(splitSentence("No match here.", "zebra")).toEqual({ before: "No match here. ", after: "" });
  });
});

describe("dictionary API helpers (fetch mocked)", () => {
  const ok = (data) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });

  it("groups definitions by part of speech, dedupes, cleans and caps at 4", async () => {
    fetch.mockReturnValueOnce(ok([
      { meanings: [
        { partOfSpeech: "adjective", definitions: [
          { definition: "Calm and peaceful." },
          { definition: "Calm and peaceful." },
          { definition: "Of or relating to calm things. Untroubled." },
          { definition: "d3" }, { definition: "d4" }, { definition: "d5" },
        ] },
      ] },
      { meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "A serene sky." }] }] },
    ]));

    const groups = await fetchAllDefinitions("Serene");
    expect(fetch).toHaveBeenCalledWith("https://api.dictionaryapi.dev/api/v2/entries/en/serene");
    expect(groups).toEqual([
      { partOfSpeech: "adjective", definitions: ["Calm and peaceful.", "Untroubled.", "d3", "d4"] },
      { partOfSpeech: "noun", definitions: ["A serene sky."] },
    ]);
  });

  it("throws a friendly error on 404", async () => {
    fetch.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(fetchAllDefinitions("qwzx")).rejects.toThrow('No definition found for "qwzx".');
  });

  it("throws on other HTTP errors and on empty payloads", async () => {
    fetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await expect(fetchAllDefinitions("x")).rejects.toThrow("Dictionary API error 500");
    fetch.mockReturnValueOnce(ok([{ meanings: [] }]));
    await expect(fetchAllDefinitions("x")).rejects.toThrow('Definition not available for "x".');
  });

  it("fetchDefinition returns the first definition", async () => {
    fetch.mockReturnValueOnce(ok([{ meanings: [{ partOfSpeech: "verb", definitions: [{ definition: "To wander." }] }] }]));
    await expect(fetchDefinition("meander")).resolves.toBe("To wander.");
  });
});
