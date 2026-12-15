# Club Hub for Android: getting it on Google Play

The Android app is the same thin shell as the iPhone app (`README.md`), around the
same live site. It lives in `android/`, next to the iPhone's `ios/`, and shares
`capacitor.config.json` and `www/` with it. Anything you change on the website
shows up in both apps at once.

You don't need a Mac or Android Studio: GitHub builds the app for you
(**Actions → Android app**). Android Studio (Windows, Mac or Linux) also works.

Already set up:

- App ID `uk.co.grassrootsclubhub.app`, name **Grassroots Club Hub**, the iPhone
  app's icon and launch screen.
- The back button goes back a page, and only leaves the app from the first one.
- Camera (QR scanner, photo uploads) and alerts permissions.
- Passkeys (fingerprint / face sign-in) once step 5 is done.
- Alerts through Firebase (step 3) and subscriptions through Google Play
  Billing via RevenueCat (step 6), like the iPhone app's.

---

## 1. Once: a Google Play developer account

Sign up at https://play.google.com/console (a one-off US$25).

- **Personal account:** Google makes a new personal account run a **closed test
  with at least 12 testers for 14 days in a row** before the app can go public.
  Club volunteers who install it from a link count.
- **Organisation account:** skips that, but needs a free D-U-N-S number for the
  business (allow a week or two).

## 2. Once: make the upload key

The upload key signs every file you send to Google Play. Make it once, on any
computer with Java (or Android Studio, which includes it):

```sh
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Pick a password and **keep `upload.jks` and the password safe** (a password
manager). Never put them in the repository.

Then add four secrets on GitHub: **the repository → Settings → Secrets and
variables → Actions → New repository secret**:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | the key file as text: `base64 -i upload.jks` on a Mac, `base64 -w0 upload.jks` on Linux |
| `ANDROID_KEYSTORE_PASSWORD` | the password you chose |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | the same password |

## 3. Once: Firebase, for alerts

**Do this before the first upload.** Android apps get alerts through Firebase, and
without its settings file the app can't register for them.

1. Go to https://console.firebase.google.com → **Add project** (Analytics isn't needed).
2. **Add app → Android**, package name `uk.co.grassrootsclubhub.app`. Download
   **`google-services.json`**.
3. Add it on GitHub as the secret **`ANDROID_GOOGLE_SERVICES_JSON`**, with the
   whole file's text as the value. (Building in Android Studio instead? Put the
   file at `ios-app/android/app/google-services.json`.)
4. **Project settings → Service accounts → Generate new private key.** That
   downloads a JSON file. In **Render** → the web service → **Environment**, add
   `FCM_SERVICE_ACCOUNT` with the whole file's text as the value.

## 4. Build it

**Actions → Android app → Run workflow.** For the version code, put `1` the first
time and one more each time after that. When it finishes (about 5 minutes),
download **app-release** from the run's page: it holds `app-release.aab`.

Every change to `ios-app/` also builds **app-debug** (`app-debug.apk`), a test copy
you can install straight onto an Android phone.

## 5. Put it on Google Play

In Play Console: **Create app**, then:

1. **Test and release → Testing → Internal testing** (or **Closed testing**
   for the 12-tester rule) → **Create new release**. Upload `app-release.aab`.
   Let Google manage the app signing key when it asks.
2. **Test and release → App integrity → App signing.** Copy both **SHA-256**
   fingerprints (the app signing key's and the upload key's). In **Render**, add:

   | Key | Value |
   | --- | --- |
   | `ANDROID_PACKAGE_NAME` | `uk.co.grassrootsclubhub.app` |
   | `ANDROID_CERT_SHA256` | both fingerprints, separated by a comma |

   Check that https://grassroots-club-hub.co.uk/.well-known/assetlinks.json shows
   them. This is what makes fingerprint / face sign-in work inside the app.
3. Fill in **Store listing** (screenshots from a phone, the icon is
   `android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png` or the 1024 one from
   `ios/`), **Privacy policy** (https://grassroots-club-hub.co.uk/privacy),
   **Data safety**, **Content rating** and **Target audience**. The App Store
   answers in `../docs/APP_STORE.md` mostly carry over.

## 6. Subscriptions through Google Play

Like Apple, Google requires clubs that subscribe *inside the app* to pay through
Google Play.

1. Play Console → **Monetise with Play → Products → Subscriptions**: make one
   subscription per plan (e.g. `grassroots_starter`, `grassroots_club`,
   `grassroots_large`). In each, add two **base plans** named
   **`<plan>-monthly`** and **`<plan>-yearly`** (e.g. `starter-monthly`,
   `starter-yearly`), at the same prices as the App Store. The site reads the
   plan from those names (`lib/billing.ts`).
2. In **RevenueCat**: add a **Google Play** app to the same project, and connect
   it with a Play service account (RevenueCat's guide walks through it). Add
   the six products to the same entitlement and to the **current offering**,
   next to the Apple ones.
3. In **Render**, add `REVENUECAT_GOOGLE_KEY`: RevenueCat → the Google Play
   app → **API keys** (it starts `goog_`).

Clubs that pay through Google Play show as "Paid through Google Play" on the
Plans page and in the platform admin.

## 7. Try it

Install the test copy, or join the internal test, and check: it opens your club,
sign-in works (email code, then a passkey), the back button goes back a page,
Finances opens, the QR scanner and photo uploads ask for permission, alerts
arrive and open the right page when tapped, links to YouTube/WhatsApp open
outside the app, and Airplane Mode shows the "No Connection" screen.

## Changing the app later

As with the iPhone app, you only rebuild to change the icon, name or
permissions. Then run the workflow again with the next version code, and upload
the new `.aab` to Play Console.
