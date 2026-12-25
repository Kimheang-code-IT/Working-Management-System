"use client";

import * as React from "react";
import encodeQR from "qr";

import { ROUTES } from "@/lib/config/env";

/** The address in the QR code, so a phone's own camera app opens the scan page too. Holds nothing about people. */
export const scanUrl = (code: string) => `${window.location.origin}${ROUTES.attendanceScan}?code=${encodeURIComponent(code)}`;

/** The station code in scanned text. It is only ever sent to the API, never opened. */
export function codeFrom(text: string): string {
  try {
    return new URL(text).searchParams.get("code") ?? text;
  } catch {
    return text;
  }
}

/** Black on white in every theme: phones read inverted codes badly. */
export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const { size, path } = React.useMemo(() => {
    const rows = encodeQR(text, "raw", { border: 3 });
    return { size: rows.length, path: rows.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("") };
  }, [text]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
