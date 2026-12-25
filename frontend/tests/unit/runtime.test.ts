import { describe, expect, it } from "vitest";

import { resolveRuntime } from "@/lib/config/runtime";

describe("resolveRuntime", () => {
  it("defaults to mock (demo auth) in development and tests", () => {
    expect(resolveRuntime({ nodeEnv: "development" })).toMatchObject({ mode: "mock", demoAuth: true, configError: null });
    expect(resolveRuntime({ nodeEnv: "test" })).toMatchObject({ mode: "mock", demoAuth: true });
  });

  it("never enables demo auth in production without the explicit opt-in", () => {
    const prod = resolveRuntime({ nodeEnv: "production" });
    expect(prod.mode).toBe("http");
    expect(prod.demoAuth).toBe(false);
  });

  it("refuses an explicit mock request in production without the demo flag", () => {
    const config = resolveRuntime({ nodeEnv: "production", apiMode: "mock", apiBaseUrl: "https://api.example.test" });
    expect(config.mode).toBe("http");
    expect(config.demoAuth).toBe(false);
    expect(config.configError).toMatch(/demo mode is disabled/i);
  });

  it("allows a demo deployment only with NEXT_PUBLIC_WMS_DEMO=true", () => {
    expect(resolveRuntime({ nodeEnv: "production", demo: "true" })).toMatchObject({ mode: "mock", demoAuth: true });
    expect(resolveRuntime({ nodeEnv: "production", demo: "1" }).demoAuth).toBe(false);
  });

  it("fails safely when the API URL is missing in http mode", () => {
    const config = resolveRuntime({ nodeEnv: "production" });
    expect(config.apiBaseUrl).toBeNull();
    expect(config.configError).toMatch(/not configured/i);
  });

  it("normalises the base URL", () => {
    const config = resolveRuntime({ nodeEnv: "production", apiBaseUrl: " https://api.example.test/// " });
    expect(config).toMatchObject({ mode: "http", apiBaseUrl: "https://api.example.test", configError: null });
  });

  it("uses the API as soon as its address is set, even where the preview flag is on", () => {
    const apiBaseUrl = "https://api.example.test";
    for (const nodeEnv of ["production", "development"]) {
      expect(resolveRuntime({ nodeEnv, demo: "true", apiBaseUrl })).toMatchObject({ mode: "http", demoAuth: false, configError: null });
    }
  });

  it("ignores unknown modes", () => {
    expect(resolveRuntime({ nodeEnv: "production", apiMode: "fake", apiBaseUrl: "https://a.test" }).mode).toBe("http");
  });
});
