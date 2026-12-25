import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono, Siemreap } from "next/font/google"

import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SessionProvider } from "@/lib/session"
import { PreferencesProvider } from "@/lib/preferences"
import { APP_DESCRIPTION, APP_NAME, APP_TAGLINE, SITE_URL } from "@/lib/config/env"
import { cn } from "@/lib/utils";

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
  applicationName: APP_NAME,
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: APP_DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  openGraph: { type: "website", siteName: APP_NAME, title: `${APP_NAME}: ${APP_TAGLINE}`, description: APP_DESCRIPTION },
  twitter: { card: "summary_large_image" },
  // Every page is private unless it says otherwise; only the sign-in page does.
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
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
