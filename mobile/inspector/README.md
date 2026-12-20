# PI Inspector (Android and iOS)

The inspector app (SSOT 34, 141). Expo SDK 58 + React Native, TypeScript, sharing `@pi/domain` with the web apps
and the API, so the rules on the phone are the server's rules.

**This version (0.4):** sign-in with the staff account, the inspections assigned to you, and recording an
inspection on the phone: check in on arrival, each checklist item's coverage (with a reason when not fully
assessed), issues with severity, observations, measurements, photos and short videos (up to 60 seconds, with sound: film the defect, not people) from the camera, room sizes, and submit. Work is
saved on the phone first (SQLite and app files) and syncs on its own: a few seconds after a change, when the app
comes back to the front and when the connection returns. Photos go up in resumable parts (after a break only the
missing parts are sent again) and leave the phone once the server has checked them. Jobs and checklists open
offline. Battery and storage warnings. If another device saved a newer copy, you choose which to keep (photos still
on the phone are never lost). Uploads continue while the app is closed (a background task the phone runs every 15 minutes or more). Job
notifications (scheduled, sent back by quality review, cancelled) open the job when tapped, in builds with an Expo
project id. Not yet: video.

## Sample mode

Without `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_OIDC_ISSUER` the app needs no server or sign-in and shows the
labelled sample jobs from `@pi/domain/sample-inspection`. The APK built by CI with empty inputs is in sample mode.

## Try it on a phone without any account

1. Actions → **Mobile · Android APK** → Run workflow (leave the addresses empty for sample mode).
2. Download the `pi-inspector-android` artifact from the run, unzip it and open the `.apk` on an Android phone
   (allow installs from that source when asked).

The APK is signed with a debug key: for testing only. Store builds need the Google Play and Apple accounts (SSOT 141.6).

## Develop

```sh
pnpm install
cp mobile/inspector/.env.example mobile/inspector/.env.local   # optional: point at a local API and Keycloak
pnpm --filter @pi/mobile-inspector android    # builds a development app on an emulator or USB phone
pnpm --filter @pi/mobile-inspector start      # Metro, once the development app is installed
```

Expo Go cannot complete sign-in (Keycloak only accepts the app's own `pi-inspector://auth/callback` address), so use
a development build (`expo run:android` / `expo run:ios`). Android blocks plain `http://` by default: use `https://`
addresses, or sample mode, on a phone.

| Setting | Meaning |
|---|---|
| `EXPO_PUBLIC_API_URL` | The API, e.g. `https://api.example.com` |
| `EXPO_PUBLIC_OIDC_ISSUER` | The staff realm, e.g. `https://staff-auth.example.com/realms/pi-staff` |
| `EXPO_PUBLIC_OIDC_CLIENT_ID` | `pi-inspector-mobile` (default) |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | Expo project id for job notifications (needs the Expo account and Firebase / Apple push credentials). Empty: no notifications |

## How it works

- **Sign-in** (`lib/auth.tsx`): Authorization Code + PKCE in the system browser; tokens only in the keychain /
  keystore (`expo-secure-store`); refreshed a minute before they expire, one refresh at a time (Keycloak rotates
  refresh tokens); revoked on sign-out. Accounts without the `inspector_app.use` permission are signed out.
- **Start-up** (`lib/session.tsx`): asks `GET /v1/app-config` whether this version is still supported (blocks use
  when an update is required), then checks the phone in (`POST /v1/me/devices`). A phone removed in Settings — here or
  on another phone — gets `410 device-removed` and is signed out.
- **API** (`lib/api.ts`): bearer token, `Idempotency-Key` on every write, the server's own error text.
- **Links**: `/inspector/jobs/ID` (the staff site) and `pi-inspector://jobs/ID` open that job (`app/+native-intent.tsx`, `lib/links-core.ts`).
- **Thumbnails**: after a photo is stored and checked, its 320 px preview goes up as the evidence thumbnail, so lists elsewhere load quickly (best effort).
- **Capture** (`lib/drafts.ts`, `lib/photos.ts`, `lib/sync.ts`): drafts in SQLite (`expo-sqlite/kv-store`), full-size
  JPEGs in the app's documents folder with a 320 px preview, sync per job (photos in 5 MiB parts with SHA-256, then the
  draft; the server refuses an older copy). The conversion to the API's draft is shared with the web inspector
  (`@pi/domain/inspection-sync`) and the completeness rules are the server's (`@pi/domain/inspection-rules`).
- **Session** (`lib/tokens.ts`): outside React, so the screens and the background task share one session and one
  refresh at a time. An access token that expires while offline keeps the session until it can be refreshed.
- **Background uploads** (`lib/background.ts`): `expo-background-task`, registered after sign-in, removed on sign-out;
  sends drafts that changed and photos still waiting. The phone decides when it runs (at most every 15 minutes).
- **Notifications** (`lib/push.ts`): permission asked only after an inspector signs in; the Expo push token goes up
  with the device check-in. The API (`PUSH_PROVIDER=expo`) sends property and time, never the customer.
- Pure logic (`lib/*-core.ts`) has unit tests: `pnpm --filter @pi/mobile-inspector test`.

## Versions

Expo picks the versions of its packages for the SDK. After changing dependencies, run the **Lockfile** workflow: it
runs `expo:pin` and pushes `package.json` and `pnpm-lock.yaml` to the `chore/lockfile` branch. CI checks the versions
with `expo install --check`.
