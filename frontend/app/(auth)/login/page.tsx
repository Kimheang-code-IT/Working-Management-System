import type { Metadata } from "next";

import { LoginForm } from "@/components/login-form";
import { APP_DESCRIPTION, APP_NAME, ROUTES } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Sign in",
  description: `Sign in to ${APP_NAME}. ${APP_DESCRIPTION}`,
  // The one public page. "?next=…" addresses count as the same page.
  alternates: { canonical: ROUTES.login },
  robots: { index: true, follow: false },
};

export default function LoginPage() {
  return <LoginForm />;
}
