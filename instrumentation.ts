// Error reporting to Sentry, on the server, when SENTRY_DSN is set (lib/sentryScrub.ts
// keeps passwords and personal details out of the reports). And the clock for
// the reminders to send results to Full-Time (lib/resultsTimer.ts).
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "./lib/sentryScrub";

export async function register() {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (dsn) Sentry.init(sentryOptions(dsn));
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("./lib/resultsTimer")).startResultsTimer();
}

export const onRequestError = Sentry.captureRequestError;
