/**
 * Runtime mode: which API transport the app uses and whether demo (mock)
 * sign-in is allowed. Decided once, from build-time environment variables.
 *
 *   NEXT_PUBLIC_WMS_API_MODE      "mock" | "http"   (optional)
 *   NEXT_PUBLIC_WMS_DEMO          "true" to allow mock mode in a production build
 *   NEXT_PUBLIC_WMS_API_BASE_URL  FastAPI origin, e.g. https://api.example.com
 *
 * Rules (fail safe):
 * - An API address switches the app to "http", in every kind of build.
 * - Development/test builds without one default to "mock" (demo data, demo sign-in).
 * - Production builds default to "http". Mock mode — and with it the demo
 *   sign-in that accepts any 8+ character password — is only possible in
 *   production when NEXT_PUBLIC_WMS_DEMO=true is set explicitly.
 *   vercel.json sets it for the public preview; it has no effect once the
 *   API address is set.
 * - "http" without NEXT_PUBLIC_WMS_API_BASE_URL is a configuration
 *   error: every request fails with 503 `api_not_configured`. There is never
 *   a silent fallback to mock data.
 */

export type ApiMode = "mock" | "http"

export type RuntimeConfig = {
  mode: ApiMode
  /** Mock sign-in (fixture accounts, any 8+ char password) is allowed. */
  demoAuth: boolean
  /** FastAPI origin without a trailing slash; null when not configured. */
  apiBaseUrl: string | null
  /** Human-readable reason when the selected mode can't work. */
  configError: string | null
}

export type RuntimeEnv = {
  nodeEnv?: string
  apiMode?: string
  demo?: string
  apiBaseUrl?: string
}

export function resolveRuntime(env: RuntimeEnv): RuntimeConfig {
  const production = env.nodeEnv === "production"
  const demoOptIn = env.demo === "true"
  const requested: ApiMode | null = env.apiMode === "mock" || env.apiMode === "http" ? env.apiMode : null

  const apiBaseUrl = env.apiBaseUrl?.trim().replace(/\/+$/, "") || null

  let mode: ApiMode = requested ?? (apiBaseUrl || (production && !demoOptIn) ? "http" : "mock")
  let configError: string | null = null

  if (mode === "mock" && production && !demoOptIn) {
    // Asked for mock in production without the explicit demo flag: refuse.
    mode = "http"
    configError =
      "Demo mode is disabled in production builds. Set NEXT_PUBLIC_WMS_DEMO=true for a demo deployment, or configure the Work Management API."
  }

  if (mode === "http" && !apiBaseUrl && !configError) {
    configError = "The Work Management API is not configured (NEXT_PUBLIC_WMS_API_BASE_URL is missing)."
  }

  return { mode, demoAuth: mode === "mock", apiBaseUrl, configError }
}

/** What people see instead of `configError`, which is for whoever deploys the app. */
export const UNAVAILABLE_MESSAGE = "Work Management isn't available right now. Please try again later."

/**
 * The app's runtime config. `process.env.NEXT_PUBLIC_*` must be written out
 * literally so Next.js can inline the values at build time.
 */
export const RUNTIME: RuntimeConfig = resolveRuntime({
  nodeEnv: process.env.NODE_ENV,
  apiMode: process.env.NEXT_PUBLIC_WMS_API_MODE,
  demo: process.env.NEXT_PUBLIC_WMS_DEMO,
  apiBaseUrl: process.env.NEXT_PUBLIC_WMS_API_BASE_URL,
})
