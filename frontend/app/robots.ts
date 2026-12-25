import type { MetadataRoute } from "next"

import { SITE_URL } from "@/lib/seo"

/**
 * Private pages are deliberately not listed here: robots.txt is public, and a
 * blocked page can't show its "noindex". They redirect to login and are
 * "noindex" by default (app/layout.tsx).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
