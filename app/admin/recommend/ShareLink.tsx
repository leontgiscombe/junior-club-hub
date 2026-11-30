"use client";

// The club's referral link: copy it, or send it with the phone's share sheet.
import { useState } from "react";
import { toast } from "@/lib/dialog";
import { haptic } from "@/lib/haptics";

export default function ShareLink({ url, clubName }: { url: string; clubName: string }) {
  const [copied, setCopied] = useState(false);
  const message = `We use Grassroots Club Hub to run ${clubName}: fixtures, who's coming, results, kit and subs, all in one app. Sign up through our link and you get 60 days free:`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      haptic();
      toast("Link copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("Couldn't copy — press and hold the link instead", "error");
    }
  }
  async function share() {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: "Grassroots Club Hub", text: message, url });
    } catch {}
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="select-all break-all rounded-2xl bg-gray-100 px-4 py-3 font-mono text-sm dark:bg-white/10">{url}</div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={share} className="press rounded-2xl bg-green-700 py-3 font-bold text-white">
          Share
        </button>
        <button type="button" onClick={copy} className="press rounded-2xl bg-white py-3 font-bold text-gray-900 shadow-sm dark:bg-[#2c2c2e] dark:text-gray-50">
          {copied ? "Copied ✓" : "Copy link"}
        </button>
      </div>
    </div>
  );
}
