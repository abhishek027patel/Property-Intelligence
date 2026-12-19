# @pi/mobile-kit

What the mobile apps share (SSOT 141): each app calls `configureKit` once (`lib/config.ts`, imported first by its
root layout) with its app name, Keycloak client, address scheme and server.

| Module | What it does |
|---|---|
| `config` | `configureKit` / `kit()`; sample mode when no server is set |
| `tokens`, `auth`, `sign-in` | Keycloak sign-in (PKCE in the system browser), the session outside React (one refresh at a time; usable by background tasks), revoke on sign-out |
| `api`, `api-core` | API calls with the token and an Idempotency-Key on writes; `useResource` with an offline copy |
| `device`, `devices` | App version check, device check-in, the list of the account's phones with remove |
| `push` | Notification permission after sign-in, the Expo push token, a tapped notification opens its screen (the app navigates: the kit never imports the router) |
| `session` | The start-up gate: supported version, signed in with the app's permission, phone checked in |
| `theme`, `ui` | The platform palette and basic components (Button, Banner, Loading, SampleTag) |

Expo and React Native packages are peer dependencies; the dev dependencies use the apps' versions so pnpm resolves
one copy of each. When the Lockfile workflow changes the apps' Expo versions, update them here too.
