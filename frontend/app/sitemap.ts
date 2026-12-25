import type { MetadataRoute } from "next"

import { INDEXED_ROUTES, SITE_URL } from "@/lib/seo"

export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXED_ROUTES.map((path) => ({ url: `${SITE_URL}${path}` }))
}
