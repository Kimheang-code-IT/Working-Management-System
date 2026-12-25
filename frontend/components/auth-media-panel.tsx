/**
 * Picture beside the sign-in and sign-up forms: a document being read.
 * Browsers keep the file for a day, so rename it when the picture changes.
 * A background inside a media query, so phones never download it.
 */
export function AuthMediaPanel() {
  return (
    <div
      className="hidden bg-white bg-contain bg-center bg-no-repeat md:block md:bg-[url(/auth-scan.svg)]"
      aria-hidden="true"
    />
  );
}
