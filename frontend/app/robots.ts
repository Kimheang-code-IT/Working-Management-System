import type { MetadataRoute } from "next"

/**
 * Nothing is blocked here on purpose: a search engine has to open a page to see its "noindex", which every page except
 * the sign-in page has (app/layout.tsx). A blocked address could still be listed without its contents.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" } }
}
