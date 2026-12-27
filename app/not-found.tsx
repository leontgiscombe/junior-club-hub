// A page that isn't there: an old link, a removed game, or something the club
// has switched off. In the club's look, with a way back.
import Link from "next/link";
import { getClub } from "@/lib/settings";
import { getTenant } from "@/lib/tenant";

export default async function NotFound() {
  const crest = (await getTenant()) ? (await getClub()).crest : null;
  return (
    <main className="themed grid min-h-screen place-items-center bg-[#f2f2f7] p-5 text-gray-900 dark:bg-black dark:text-gray-50">
      <title>Page not found</title>
      <div className="w-full max-w-sm rounded-3xl bg-white p-8 text-center shadow-sm dark:bg-[#1c1c1e]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {crest && <img src={crest.src} alt="" className="mx-auto h-20 w-20 object-contain" />}
        <h1 className="mt-4 text-2xl font-extrabold">We can&apos;t find that page</h1>
        <p className="mt-2 text-gray-500 dark:text-gray-400">The link may be old, or what it opened has been removed.</p>
        <Link href="/" className="press mt-6 block rounded-2xl bg-green-700 py-3.5 font-bold text-white">
          Go to Home
        </Link>
      </div>
    </main>
  );
}
