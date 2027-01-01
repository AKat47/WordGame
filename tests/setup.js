import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// Node >= 22 ships its own experimental global `localStorage`, which can shadow
// jsdom's and is non-functional without --localstorage-file. Always use jsdom's.
if (typeof globalThis.localStorage?.clear !== "function" && globalThis.jsdom) {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: globalThis.jsdom.window.localStorage,
  });
}

// Tests must never reach a real network. Any test that needs fetch stubs it.
beforeEach(() => {
  globalThis.localStorage?.clear?.(); // absent in @vitest-environment node files
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("Unexpected network call in test"))));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
