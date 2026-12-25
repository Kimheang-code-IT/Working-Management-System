import type { NextConfig } from "next"

const api = process.env.WMS_API_ORIGIN?.trim().replace(/\/+$/, "")

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Passes API requests on, so the browser only knows one address: the page has to read the API's CSRF cookie, which it
  // can't when the API is on another host.
  async rewrites() {
    return api ? [{ source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` }] : []
  },
  async headers() {
    return [
      {
        source: "/:file(auth-glass.svg|auth-board.svg|demo/.*)",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Same origin, not DENY: document previews are shown in a frame.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // This app only: scanning attendance codes and checking the distance to the office.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
        ],
      },
    ]
  },
}

export default nextConfig
