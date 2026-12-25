// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { splitWords, useReveal } from "@/hooks/use-reveal";

let reduced = false;
beforeEach(() => {
  reduced = false;
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const show = (text: string, parts: number[], active: boolean) => {
  const done = vi.fn();
  return { done, ...renderHook(() => useReveal(text, parts, active, done)) };
};
const tick = (ms: number) => {
  for (let i = 0; i < ms; i += 10) act(() => void vi.advanceTimersByTime(10));
};

describe("useReveal", () => {
  it("shows the text first, then the parts, then finishes once", () => {
    const text = "One two three four";
    const { result, done } = show(text, [100, 100], true);
    expect(result.current).toEqual({ text: "", parts: 0 });
    tick(60);
    expect(result.current.text.length).toBeGreaterThan(0);
    expect(text.startsWith(result.current.text)).toBe(true);
    expect(result.current.parts).toBe(0);
    tick(1000);
    expect(result.current).toMatchObject({ text });
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("finishes a very long answer in a few seconds", () => {
    const { done } = show("word ".repeat(5000), [], true);
    tick(4000);
    expect(done).toHaveBeenCalled();
  });

  it("shows old answers at once, and finishes at once without animations", () => {
    expect(show("Old answer", [100], false).result.current).toEqual({ text: "Old answer", parts: 1 });
    reduced = true;
    expect(show("New answer", [100], true).done).toHaveBeenCalledTimes(1);
  });

  it("splits Khmer without losing or breaking letters", () => {
    const text = "តើខ្ញុំអាចជួយអ្វីអ្នកបាន?";
    const words = splitWords(text);
    expect(words.join("")).toBe(text);
    // No piece starts with a sign that belongs to the letter before it.
    expect(words.every((word) => !/^[\u17B4-\u17D3]/.test(word))).toBe(true);
  });
});
