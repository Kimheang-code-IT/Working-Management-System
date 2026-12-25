import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono, Siemreap } from "next/font/google"

import "./globals.css"
import dynamic from "next/dynamic"

import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SessionProvider } from "@/lib/session"
import { PreferencesProvider } from "@/lib/preferences"
import { APP_NAME } from "@/lib/config/env"
import { RUNTIME } from "@/lib/config/runtime"
import { SITE_DESCRIPTION, SITE_URL } from "@/lib/seo"
import { cn } from "@/lib/utils";

// In the HTML from the start, so it downloads with the page instead of after it.
const MockPreload = RUNTIME.mode === "mock" ? dynamic(() => import("@/lib/api/adapters/mock-preload")) : null

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" })

// The web version of Khmer OS Siemreap. Browsers fetch it only for Khmer text.
const siemreap = Siemreap({
  weight: "400",
  subsets: ["khmer"],
  variable: "--font-khmer",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
})

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  preload: false, // only some signed-in pages use it
})

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: APP_NAME,
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: SITE_DESCRIPTION,
  // Private unless a page opts in; see lib/seo.ts.
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", geist.variable, siemreap.variable)}
    >
      <body>
        <ThemeProvider>
          <TooltipProvider>
            <SessionProvider>
              <PreferencesProvider>{children}</PreferencesProvider>
            </SessionProvider>
            {MockPreload ? <MockPreload /> : null}
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
