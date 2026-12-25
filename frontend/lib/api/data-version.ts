/** The app-wide "data changed" signal: every change makes open screens load again. */

const listeners = new Set<() => void>();
let version = 0;
let changed = 0;

export function subscribeData(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDataVersion(): number {
  return version;
}

/** `routine` is the regular look for news, when nothing is known to have changed. */
export function bumpVersion(routine = false): void {
  version += 1;
  if (!routine) changed = version;
  for (const listener of listeners) listener();
}

/** Whether something changed after `since`, not counting routine looks. */
export const changedSince = (since: number): boolean => changed > since;
