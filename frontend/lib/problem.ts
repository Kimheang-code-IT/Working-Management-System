/**
 * The one message shown when something the user did didn't work. It appears as
 * a line inside the page or the open dialog (components/shared/problem-line.tsx).
 * Successes show no message: the screen itself changes.
 */

let current: string | null = null;
const listeners = new Set<() => void>();

function set(message: string | null): void {
  if (message === current) return;
  current = message;
  // Later, because some callers are inside a React state update.
  queueMicrotask(() => listeners.forEach((listener) => listener()));
}

export const showProblem = (message: string): void => set(message);
export const clearProblem = (): void => set(null);
export const getProblem = (): string | null => current;

export function subscribeProblem(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
