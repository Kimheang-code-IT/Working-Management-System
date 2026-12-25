"use client";

import * as React from "react";

import { useText } from "@/lib/preferences";

const PROBLEMS: Record<string, string> = {
  NotAllowedError: "Camera access is blocked. Allow it for this site in your browser settings, then try again.",
  NotFoundError: "No camera was found on this device.",
  NotReadableError: "The camera is used by another app. Close it and try again.",
};
const STARTING = "The camera couldn't be started. Try again.";

/** Rear camera that reports the first QR code it sees. Mount it to start, unmount it to stop. */
export function Camera({ onCode, onError }: { onCode: (text: string) => void; onError: (message: string) => void }) {
  const tx = useText();
  const video = React.useRef<HTMLVideoElement>(null);
  const report = React.useRef({ onCode, onError });
  React.useEffect(() => {
    report.current = { onCode, onError };
  });

  React.useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return report.current.onError("The camera needs a secure (https) connection.");
      try {
        // Not every browser can read QR codes by itself (Safari can't), so the reader comes with the app.
        const [{ decodeQR }, media] = await Promise.all([
          import("qr/decode.js"),
          navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } }),
        ]);
        stream = media;
        const element = video.current;
        if (stopped || !element) return stop();
        element.srcObject = media;
        await element.play();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        const look = () => {
          if (stopped) return;
          const side = Math.min(element.videoWidth, element.videoHeight);
          if (side) {
            // The middle square, which is what the person sees.
            const size = Math.min(side, 640);
            canvas.width = canvas.height = size;
            context.drawImage(element, (element.videoWidth - side) / 2, (element.videoHeight - side) / 2, side, side, 0, 0, size, size);
            try {
              const text = decodeQR(context.getImageData(0, 0, size, size));
              stop();
              return report.current.onCode(text);
            } catch {
              // No code in this picture.
            }
          }
          timer = setTimeout(look, 120);
        };
        look();
      } catch (error) {
        if (stopped) return;
        stop();
        report.current.onError(PROBLEMS[(error as Error)?.name] ?? STARTING);
      }
    };
    void start();
    return stop;
  }, []);

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black">
      <video ref={video} playsInline muted aria-label={tx("Camera")} className="size-full object-cover" />
      <div aria-hidden className="absolute inset-[15%] rounded-xl border-2 border-white/80" />
    </div>
  );
}
