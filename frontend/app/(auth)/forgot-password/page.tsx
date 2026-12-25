import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { ROUTES } from "@/lib/config/env";
import { publicPageMetadata } from "@/lib/seo";

export const metadata = publicPageMetadata({
  path: ROUTES.forgotPassword,
  title: "Reset your password | SmartOCR",
  description: "Reset the password for your SmartOCR account.",
});

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
