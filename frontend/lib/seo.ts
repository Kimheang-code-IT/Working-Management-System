import type { Metadata } from "next"

import { APP_NAME, ROUTES } from "@/lib/config/env"
import { RUNTIME } from "@/lib/config/runtime"

/**
 * SEO for the public pages. The root layout marks every page "noindex";
 * a public page opts in with `publicPageMetadata`, so a new private page can
 * never be indexed by accident.
 */

/** The one public address, used for canonical and social URLs. */
export const SITE_URL = "https://smartocr.smemini.online"

export const SITE_DESCRIPTION =
  "Upload scanned PDFs and images, extract the text with OCR, and organize the results in one workspace. For Khmer and English documents." +
  (RUNTIME.demoAuth ? " Preview release." : "")

/** Pages search engines may index (also the sitemap). */
export const INDEXED_ROUTES = [ROUTES.login, ROUTES.signup] as const

const SOCIAL_IMAGE = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: `${APP_NAME}: turn scanned documents into text you can use`,
}

export function publicPageMetadata(page: {
  path: string
  /** Full title, brand included. */
  title: string
  description: string
}): Metadata {
  const { path, title, description } = page
  const index = (INDEXED_ROUTES as readonly string[]).includes(path)
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    robots: { index, follow: true },
    openGraph: { type: "website", siteName: APP_NAME, locale: "en_US", url: path, title, description, images: [SOCIAL_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SOCIAL_IMAGE] },
  }
}

/** schema.org description of the site and the app; facts only, no ratings or prices. */
export const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: APP_NAME, inLanguage: "en" },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      url: `${SITE_URL}/`,
      name: APP_NAME,
      description: SITE_DESCRIPTION,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any (web browser)",
      image: `${SITE_URL}/og.png`,
      isPartOf: { "@id": `${SITE_URL}/#website` },
    },
  ],
}
