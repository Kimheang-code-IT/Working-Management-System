/** Small shared form checks, for quick feedback only: the API validates every field again. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Basic email shape check (one "@", a dot in the domain, no spaces). */
export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value.trim())
}

/** International-style phone: optional +, 7–15 digits, spaces/dashes/brackets allowed. */
export function isPhone(value: string): boolean {
  const digits = value.replace(/\D/g, "")
  return /^\+?[\d\s().-]+$/.test(value.trim()) && digits.length >= 7 && digits.length <= 15
}

export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const
export const AVATAR_MAX_UPLOAD_BYTES = 5 * 1024 * 1024
/** Stored avatars are resized to 256 px; this bounds the encoded data URL. */
export const AVATAR_MAX_DATA_URL_LENGTH = 400_000

/** Checks a resized image data URL (profile photo, workspace logo). */
export function isAvatarDataUrl(value: string): boolean {
  return value.length <= AVATAR_MAX_DATA_URL_LENGTH && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)
}
