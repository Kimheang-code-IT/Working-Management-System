import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/components/forgot-password-form";

export const metadata: Metadata = { title: "Forgot password", description: "How to get a new password for your account." };

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
