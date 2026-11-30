"use client";

// A button that turns a card into a picture and shares it — the phone's share
// sheet (WhatsApp, Facebook, Photos…), or a download where there isn't one.
// The card is drawn off the screen at full size (`width` × `height`), the
// way the Player of the Month poster is, and carries the "Made with" badge
// (lib/brand.tsx) so whoever sees it knows where it came from.
import { toBlob, toPng } from "html-to-image";
import { useRef, useState } from "react";
import { toast } from "@/lib/dialog";
import { haptic } from "@/lib/haptics";

export default function ShareImage({
  label,
  fileName,
  title,
  width,
  height,
  className,
  children,
}: {
  label: string;
  fileName: string;
  /** what the share sheet calls it */
  title: string;
  width: number;
  height: number;
  className?: string;
  /** the card, laid out at width × height */
  children: React.ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    const node = card.current;
    if (!node || busy) return;
    setBusy(true);
    try {
      const options = { width, height, pixelRatio: 1, cacheBust: true };
      // Safari sometimes leaves pictures and fonts out of the first go
      await toPng(node, options).catch(() => null);
      const blob = await toBlob(node, options);
      if (!blob) throw new Error("No image");
      const file = new File([blob], fileName, { type: "image/png" });
      haptic();
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title }).catch(() => {});
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch {
      toast("Couldn't make the picture — try again", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={go} disabled={busy} className={className}>
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 15V3M7 8l5-5 5 5" />
          <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
        </svg>
        {busy ? "Making the picture…" : label}
      </button>
      {/* the card, full size, off the screen */}
      <div aria-hidden="true" style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }}>
        <div ref={card} style={{ width, height, overflow: "hidden" }}>
          {children}
        </div>
      </div>
    </>
  );
}
