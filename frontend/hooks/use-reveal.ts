"use client";

import * as React from "react";

const WORD_MS = 28;
const MAX_TICKS = 90;

/** Words of a text; also right for Khmer, which has no spaces between words. */
export function splitWords(text: string): string[] {
  if (typeof Intl.Segmenter !== "function") return text.split(/(?<=\s)/);
  return Array.from(new Intl.Segmenter(/[\u1780-\u17FF]/.test(text) ? "km" : "en", { granularity: "word" }).segment(text), (part) => part.segment);
}

/**
 * Shows a new answer bit by bit: its text word by word, then each part under
 * it (`partMs` is how long each one takes). Everything shows at once when
 * `active` is false or the user has turned animations off.
 */
export function useReveal(text: string, partMs: number[], active: boolean, onDone: () => void): { text: string; parts: number } {
  const [step, setStep] = React.useState(0);
  const words = React.useMemo(() => (active ? splitWords(text) : []), [text, active]);
  // Long answers show more words at a time, so none takes longer than a few seconds.
  const perTick = Math.max(1, Math.ceil(words.length / MAX_TICKS));
  const ticks = Math.ceil(words.length / perTick);
  const parts = step - ticks;
  const finished = parts > partMs.length;
  const wait = parts <= 0 ? WORD_MS : (partMs[parts - 1] ?? 0);

  const done = React.useRef(onDone);
  React.useEffect(() => {
    done.current = onDone;
  });
  React.useEffect(() => {
    if (!active) return;
    const still =
      document.documentElement.dataset.reduceMotion === "true" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || finished) {
      done.current();
      return;
    }
    const timer = setTimeout(() => setStep(step + 1), wait);
    return () => clearTimeout(timer);
  }, [active, finished, step, wait]);

  if (!active) return { text, parts: partMs.length };
  return { text: words.slice(0, step * perTick).join(""), parts: Math.max(0, parts) };
}
