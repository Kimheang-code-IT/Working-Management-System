/** The app-wide "data changed" signal: every change makes open screens load again. */

const listeners = new Set<() => void>();
let version = 0;

export function subscribeData(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDataVersion(): number {
  return version;
}

export function bumpVersion(): void {
  version += 1;
  for (const listener of listeners) listener();
}
