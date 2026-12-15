// Whether this request comes from inside the App Store app (lib/inApp.ts). Server only.
import { headers } from "next/headers";
import { appStoreOf, isAppUserAgent } from "./inApp";

export async function inApp(): Promise<boolean> {
  return isAppUserAgent((await headers()).get("user-agent"));
}

/** Inside the app, which store it pays through ("apple" or "google"); null outside it. */
export async function inAppStore(): Promise<"apple" | "google" | null> {
  return appStoreOf((await headers()).get("user-agent"));
}
