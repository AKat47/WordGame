import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { ThemeProvider, useTheme } from "../src/context/ThemeContext";
import { THEMES } from "../src/data/themes";
import { renderWithTheme } from "./renderWithTheme";
import BigButton from "../src/components/BigButton";
import FeedbackDrawer from "../src/components/FeedbackDrawer";
import HangmanGame from "../src/games/HangmanGame";
import SpellGame from "../src/games/SpellGame";
import MatchDefinitionGame from "../src/games/MatchDefinitionGame";
import LessonRunner from "../src/screens/LessonRunner";

describe("ThemeProvider", () => {
  function Probe() {
    const { theme, themeKey, setThemeKey } = useTheme();
    return (
      <div>
        <span data-testid="key">{themeKey}</span>
        <span data-testid="name">{theme.name}</span>
        <button onClick={() => setThemeKey("twilight")}>twilight</button>
        <button onClick={() => setThemeKey("nope")}>bad</button>
      </div>
    );
  }

  it("defaults to forest, switches and persists valid keys, ignores unknown ones", () => {
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("key")).toHaveTextContent("forest");
    fireEvent.click(screen.getByText("twilight"));
    expect(screen.getByTestId("name")).toHaveTextContent(THEMES.twilight.name);
    expect(localStorage.getItem("wordgarden_theme")).toBe("twilight");
    fireEvent.click(screen.getByText("bad"));
    expect(screen.getByTestId("key")).toHaveTextContent("twilight");
  });

  it("restores a saved theme and falls back on garbage", () => {
    localStorage.setItem("wordgarden_theme", "storybook");
    const { unmount } = render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("key")).toHaveTextContent("storybook");
    unmount();
    localStorage.setItem("wordgarden_theme", "garbage");
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("key")).toHaveTextContent("forest");
  });
});

describe("BigButton / FeedbackDrawer", () => {
  it("BigButton calls onClick unless disabled", () => {
    const onClick = vi.fn();
    const { rerender } = renderWithTheme(<BigButton onClick={onClick}>Go</BigButton>);
    fireEvent.click(screen.getByText("Go"));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<ThemeProvider><BigButton onClick={onClick} disabled>Go</BigButton></ThemeProvider>);
    fireEvent.click(screen.getByText("Go"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("FeedbackDrawer shows the correct answer only when wrong", () => {
    const onContinue = vi.fn();
    const { rerender } = renderWithTheme(
      <FeedbackDrawer correct={false} correctAnswer="frugal" explanation="why" onContinue={onContinue} />
    );
    expect(screen.getByText("Almost!")).toBeInTheDocument();
    expect(screen.getByText("frugal")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Continue"));
    expect(onContinue).toHaveBeenCalled();
    rerender(<ThemeProvider><FeedbackDrawer correct correctAnswer="frugal" onContinue={onContinue} /></ThemeProvider>);
    expect(screen.getByText("Wonderful!")).toBeInTheDocument();
    expect(screen.queryByText(/Correct answer/)).not.toBeInTheDocument();
  });
});

describe("HangmanGame", () => {
  const q = { word: "pious", meaning: "deeply religious" };

  it("reveals correct letters, counts only new wrong guesses, and reports a win", async () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn();
    renderWithTheme(<HangmanGame q={q} onAnswer={onAnswer} answered={false} />);
    expect(screen.getByText("Hint: deeply religious")).toBeInTheDocument();
    expect(screen.getByText("6 chances left")).toBeInTheDocument();

    fireEvent.click(screen.getByText("z"));
    fireEvent.click(screen.getByText("z")); // repeat guess is ignored
    expect(screen.getByText("5 chances left")).toBeInTheDocument();

    for (const l of ["p", "i", "o", "u", "s"]) fireEvent.click(screen.getByText(l));
    expect(screen.getByText("P")).toBeInTheDocument();
    expect(screen.getByText(/"pious" — deeply religious/)).toBeInTheDocument();

    expect(onAnswer).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(900); });
    expect(onAnswer).toHaveBeenCalledWith(true, "pious");
  });

  it("reports a loss after 6 wrong guesses and reveals the word", () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn();
    renderWithTheme(<HangmanGame q={q} onAnswer={onAnswer} answered={false} />);
    for (const l of ["a", "b", "c", "d", "e", "f"]) fireEvent.click(screen.getByText(l));
    expect(screen.getByText("No more chances!")).toBeInTheDocument();
    expect(screen.getByText('The word was "pious"')).toBeInTheDocument();
    fireEvent.click(screen.getByText("g")); // no more guesses after game over
    act(() => { vi.advanceTimersByTime(900); });
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(false, "pious");
  });
});

describe("SpellGame", () => {
  const q = { meaning: "a small pet", correct: "cat", letters: ["t", "x", "a", "c"] };

  it("only submits once every slot is filled, and checks the spelling", () => {
    const onAnswer = vi.fn();
    renderWithTheme(<SpellGame q={q} onAnswer={onAnswer} answered={false} />);
    fireEvent.click(screen.getByText("Check"));
    expect(onAnswer).not.toHaveBeenCalled();

    for (const l of ["c", "a", "t"]) fireEvent.click(screen.getByText(l));
    fireEvent.click(screen.getByText("Check"));
    expect(onAnswer).toHaveBeenCalledWith(true, "cat");
  });

  it("reports a wrong spelling and lets the player un-pick a slot", () => {
    const onAnswer = vi.fn();
    renderWithTheme(<SpellGame q={q} onAnswer={onAnswer} answered={false} />);
    for (const l of ["t", "a", "x"]) fireEvent.click(screen.getByText(l));
    fireEvent.click(screen.getByText("Check"));
    expect(onAnswer).toHaveBeenLastCalledWith(false, "tax");

    fireEvent.click(screen.getByText("x")); // tap the filled slot to return the letter
    fireEvent.click(screen.getByText("Check"));
    expect(onAnswer).toHaveBeenCalledTimes(1); // not full any more
  });
});

describe("MatchDefinitionGame", () => {
  const q = {
    word: "frugal", correct: "careful with money",
    sentenceParts: { before: "Grandma was ", after: " and saved." },
    options: ["very loud", "careful with money", "deeply religious", "calm"],
  };

  it("renders the sentence and options and reports the choice", async () => {
    const onAnswer = vi.fn();
    renderWithTheme(<MatchDefinitionGame q={q} onAnswer={onAnswer} answered={false} />);
    expect(screen.getByText(/Grandma was/)).toBeInTheDocument();
    expect(screen.getByText("D")).toBeInTheDocument();
    fireEvent.click(screen.getByText("very loud"));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(false, "very loud"));
  });

  it("ignores clicks once answered", async () => {
    const onAnswer = vi.fn();
    renderWithTheme(<MatchDefinitionGame q={q} onAnswer={onAnswer} answered />);
    fireEvent.click(screen.getByText("careful with money"));
    await new Promise(r => setTimeout(r, 350));
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

describe("LessonRunner", () => {
  const mk = (word, meaning) => ({
    type: "definition", word, correct: meaning, sentenceParts: { before: "A ", after: " day." },
    options: [meaning, "wrong one", "wrong two", "wrong three"],
    praise: `Yes, ${word}!`, explanation: `${word} means ${meaning}`,
  });

  it("walks through questions, tracks hearts, and reports xp/accuracy on completion", async () => {
    const onComplete = vi.fn();
    renderWithTheme(
      <LessonRunner questions={[mk("serene", "calm"), mk("rustic", "rural")]} onExit={() => {}} onComplete={onComplete} />
    );
    expect(screen.getByText("5")).toBeInTheDocument(); // hearts

    fireEvent.click(screen.getByText("calm"));
    expect(await screen.findByText("Wonderful!")).toBeInTheDocument();
    expect(screen.getByText("Yes, serene!")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Continue"));

    expect(screen.getAllByText("rustic").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText("wrong one"));
    expect(await screen.findByText("Almost!")).toBeInTheDocument();
    expect(screen.getByText("rustic means rural")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument(); // lost a heart
    fireEvent.click(screen.getByText("Continue"));

    await waitFor(() => expect(onComplete).toHaveBeenCalledWith({ xp: 26, accuracy: 50, words: 2 }));
  });

  it("calls onExit from the close button area", () => {
    const onExit = vi.fn();
    const { container } = renderWithTheme(
      <LessonRunner questions={[mk("serene", "calm")]} onExit={onExit} onComplete={() => {}} />
    );
    fireEvent.click(container.querySelector("svg").parentElement);
    expect(onExit).toHaveBeenCalled();
  });
});
