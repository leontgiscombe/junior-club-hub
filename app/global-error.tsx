"use client";

// When a page crashes outright: report it to Sentry (if it's set up) and offer
// to try again, instead of a blank screen. A page whose download was cut off
// (signal lost, or Safari dropping it as the phone moves on to another page)
// lands here too: that isn't a fault in the app, so it isn't reported, and the
// page is quietly fetched again once before anything is said.
import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import "./globals.css";
import HomeWallpaper from "./components/HomeWallpaper";

// how Safari, Chrome, Firefox and React each word a download cut off part-way
const CUT_OFF = /^(Load failed|The network connection was lost\.?|network error|Failed to fetch|NetworkError when attempting to fetch resource\.?|Error in input stream|Connection closed\.?)$/i;
const isCutOff = (error: unknown) => error instanceof Error && CUT_OFF.test(error.message);

const RETRY_MS = 1000;
/** When the page was last fetched again by itself, so it can't go round and round. */
let lastRetry = -Infinity;
const retriedLately = () => performance.now() - lastRetry < 30_000;

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const cutOff = isCutOff(error);
  // the error being quietly retried, if this is the first in a while
  const [quietFor] = useState(() => (cutOff && !retriedLately() ? error : null));
  const [waited, setWaited] = useState(false);
  const quiet = quietFor !== null && quietFor === error && !waited;

  useEffect(() => {
    if (!isCutOff(error)) Sentry.captureException(error);
  }, [error]);

  useEffect(() => {
    if (!quiet) return;
    const again = setTimeout(() => {
      if (!navigator.onLine) return setWaited(true);
      lastRetry = performance.now();
      retry();
    }, RETRY_MS);
    // still nothing: say so
    const giveUp = setTimeout(() => setWaited(true), RETRY_MS + 5000);
    return () => {
      clearTimeout(again);
      clearTimeout(giveUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- retry is the same function throughout
  }, [quiet]);

  return (
    <html lang="en" className="h-full">
      <body className="relative isolate flex min-h-full items-center justify-center bg-gray-50 p-6 text-center font-sans antialiased">
        <HomeWallpaper />
        <title>{quiet ? "Loading…" : cutOff ? "Connection lost" : "Something went wrong"}</title>
        <div className={`max-w-sm rounded-lg bg-gray-50 p-6 ${quiet ? "invisible" : ""}`}>
          <div className="text-5xl">⚽</div>
          <h1 className="mt-3 text-2xl font-extrabold text-gray-900">{cutOff ? "Connection lost" : "Something went wrong"}</h1>
          <p className="mt-2 text-gray-500">
            {cutOff
              ? "The page didn’t finish loading. Check your signal and try again."
              : "Sorry — that page hit a problem. We’ve been told about it."}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button onClick={() => retry()} className="rounded-xl bg-green-600 px-5 py-3 font-bold text-white hover:bg-green-700">
              Try Again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="rounded-xl border border-gray-200 bg-white px-5 py-3 font-bold text-gray-700 hover:bg-gray-100">
              Home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
