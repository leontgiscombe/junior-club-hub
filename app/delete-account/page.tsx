// Deleting your account: the steps first, then what goes and what's kept. On
// the platform's address and every club's, signed in or not (proxy.ts): it's
// the "Delete account URL" on the Google Play listing, and Google asks for the
// steps to lead, with what's deleted, what's kept and for how long.
import Link from "next/link";
import { LegalPage, List, Part } from "../components/LegalPage";
import { operator } from "@/lib/legal";
import { PLATFORM_NAME } from "@/lib/tenant";

export const metadata = { title: `Delete Your Account – ${PLATFORM_NAME}` };

export default function DeleteAccountPage() {
  const contact = operator().email;
  const mail = contact ? (
    <a href={`mailto:${contact}?subject=Delete%20my%20account`} className="font-semibold text-green-700 underline dark:text-green-400">
      {contact}
    </a>
  ) : (
    <Link href="/support" className="font-semibold text-green-700 underline dark:text-green-400">Help &amp; Support</Link>
  );
  return (
    <LegalPage
      title="Delete Your Account"
      intro={`How to delete your ${PLATFORM_NAME} account, in the app or on the website, and what happens to your information.`}
    >
      <Part title="How to delete your account">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Open the {PLATFORM_NAME} app (or the website) and sign in.</li>
          <li>Tap <strong>Your Account</strong>, then <strong>Sign-In &amp; Security</strong>.</li>
          <li>Tap <strong>Delete Account</strong>, type <strong>DELETE</strong> and confirm.</li>
        </ol>
        <p className="mt-3">
          It happens straight away. If you&apos;re the only admin of a club that has other members, you&apos;re asked to
          make someone else a club admin first, so the club isn&apos;t left without one.
        </p>
        <p className="mt-3">
          Can&apos;t sign in? Email {mail}{" "}from the address your account uses, asking us to delete it. We&apos;ll confirm
          it&apos;s you and delete it within 30 days.
        </p>
      </Part>

      <Part title="What's deleted">
        <List
          items={[
            <>Your account: your name, email address, mobile number and profile photo.</>,
            <>Your passkeys and every device you&apos;re signed in on.</>,
            <>Your place at every club, your role there, and your link to the children you added.</>,
            <>Your phones&apos; alerts, and the devices you set up to open Finances.</>,
            <>Kit requests you made that haven&apos;t been sorted yet.</>,
          ]}
        />
      </Part>

      <Part title="What's kept">
        <List
          items={[
            <>
              <strong>Your club&apos;s own records</strong>{" "}stay with the club, as they belong to it: squad lists, match
              logs, results and awards. That includes a child&apos;s place in a squad, with their photo, medical notes and
              emergency contact, until a coach takes them out of the squad. To have something about you or your child
              removed, ask the club, or email {mail}.
            </>,
            <>Kit requests that were already sorted stay in the club&apos;s records, without your name.</>,
            <>
              <strong>Backups</strong>: the nightly backup copies expire on their own after 8 days, so your information is
              gone from them within 8 days of deleting your account.
            </>,
            <>
              <strong>Subscription records</strong>: a club&apos;s payment records are kept by the store it paid through
              (Apple, Google Play or Stripe) as the law requires. They belong to the club, not to you.
            </>,
          ]}
        />
      </Part>

      <Part title="Deleting some information but keeping your account">
        <p>
          In <strong>Your Account</strong>{" "}you can change your details, remove your profile photo, take a child off your
          account, and turn alerts off on any phone, without deleting your account. A club&apos;s coaches can remove a
          child from the squad, which deletes their photo, medical notes and emergency contact. See the{" "}
          <Link href="/privacy" className="font-semibold text-green-700 underline dark:text-green-400">Privacy Policy</Link>{" "}
          for everything we keep and why.
        </p>
      </Part>
    </LegalPage>
  );
}
