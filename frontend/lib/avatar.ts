import { AVATAR_MAX_UPLOAD_BYTES, AVATAR_TYPES, isAvatarDataUrl } from "@/lib/validation";

const SIZE = 256;

/** Returns an error message, or null when the file may be used as an avatar. */
export function avatarFileError(file: File): string | null {
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return "Choose a PNG, JPEG or WebP image.";
  if (file.size > AVATAR_MAX_UPLOAD_BYTES) return "Choose an image under 5 MB.";
  if (file.size === 0) return "That file is empty.";
  return null;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file isn't a readable image."));
    };
    image.src = url;
  });
}

/**
 * Center-crops to a square and re-encodes at 256 px (WebP, or PNG where the
 * browser can't encode WebP). Re-encoding drops metadata such as GPS EXIF.
 * The server validates the result again.
 */
export async function resizeAvatar(file: File): Promise<string> {
  const error = avatarFileError(file);
  if (error) throw new Error(error);
  const image = await loadImage(file);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) throw new Error("That file isn't a readable image.");
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't process images.");
  context.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    SIZE,
    SIZE,
  );
  let dataUrl = canvas.toDataURL("image/webp", 0.85);
  if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/png");
  if (!isAvatarDataUrl(dataUrl)) throw new Error("That image couldn't be processed. Try a different one.");
  return dataUrl;
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}
