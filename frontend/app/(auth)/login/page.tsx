import { LoginForm } from "@/components/login-form";
import { ROUTES } from "@/lib/config/env";
import { publicPageMetadata, SITE_DESCRIPTION, STRUCTURED_DATA } from "@/lib/seo";

export const metadata = publicPageMetadata({
  path: ROUTES.login,
  title: "SmartOCR: OCR for Khmer and English documents",
  description: SITE_DESCRIPTION,
});

export default function LoginPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA).replace(/</g, "\\u003c") }}
      />
      <LoginForm />
    </>
  );
}
