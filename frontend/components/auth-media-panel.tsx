/**
 * Picture beside the sign-in form: a small task board. Browsers keep the file for a day, so rename it when the picture
 * changes. A background inside a media query, so phones never download it.
 */
export function AuthMediaPanel() {
  return <div className="hidden bg-slate-50 bg-contain bg-center bg-no-repeat md:block md:bg-[url(/auth-board.svg)]" aria-hidden="true" />;
}
