/**
 * Small shared form validators. Client-side checks are for feedback only —
 * the API must validate every field again.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Basic email shape check (one "@", a dot in the domain, no spaces). */
export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value.trim())
}

export type ProfileFields = {
  name: string
  displayName: string | null
  phone: string | null
  position: string | null
  organization: string | null
}

/** International-style phone: optional +, 7–15 digits, spaces/dashes/brackets allowed. */
export function isPhone(value: string): boolean {
  const digits = value.replace(/\D/g, "")
  return /^\+?[\d\s().-]+$/.test(value.trim()) && digits.length >= 7 && digits.length <= 15
}

/** Field → message for every invalid profile field (empty object = valid). */
export function profileErrors(input: ProfileFields): Partial<Record<keyof ProfileFields, string>> {
  const errors: Partial<Record<keyof ProfileFields, string>> = {}
  const name = input.name.trim()
  if (!name) errors.name = "Enter your full name."
  else if (name.length > 80) errors.name = "Keep your name under 80 characters."
  if ((input.displayName ?? "").trim().length > 40) errors.displayName = "Keep the display name under 40 characters."
  const phone = (input.phone ?? "").trim()
  if (phone && !isPhone(phone)) errors.phone = "Enter a phone number with 7–15 digits, e.g. +855 12 345 678."
  if ((input.position ?? "").trim().length > 80) errors.position = "Keep the job title under 80 characters."
  if ((input.organization ?? "").trim().length > 80) errors.organization = "Keep the organization under 80 characters."
  return errors
}

/** Trims every field and turns empty optional fields into null. */
export function cleanProfile(input: ProfileFields): ProfileFields {
  const optional = (value: string | null) => (value ?? "").trim() || null
  return {
    name: input.name.trim(),
    displayName: optional(input.displayName),
    phone: optional(input.phone),
    position: optional(input.position),
    organization: optional(input.organization),
  }
}

export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const
export const AVATAR_MAX_UPLOAD_BYTES = 5 * 1024 * 1024
/** Stored avatars are resized to 256 px; this bounds the encoded data URL. */
export const AVATAR_MAX_DATA_URL_LENGTH = 400_000

/** Checks a resized avatar data URL (server-side rule, also used by the mock API). */
export function isAvatarDataUrl(value: string): boolean {
  return (
    value.length <= AVATAR_MAX_DATA_URL_LENGTH &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)
  )
}
