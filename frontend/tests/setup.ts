import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// The mock API waits 150–250 ms per call so loading states are visible in
// the browser; tests don't need that.
vi.mock("@/lib/config/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/config/env")>();
  return {
    ...actual,
    MOCK_CONFIG: { ...actual.MOCK_CONFIG, latencyMs: 0, mutationLatencyMs: 0, assistantMs: 0 },
  };
});

// Browser APIs jsdom doesn't implement, used by shadcn/Base UI components.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});
