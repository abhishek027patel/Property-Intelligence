# Property Intelligence for customers (Android and iOS)

The customer app (SSOT 141.4). Expo SDK 58 + React Native, sharing `@pi/mobile-kit` with the inspector app, the
customer API client with the websites (`@pi/web-auth/customer`), and the rules with everyone (`@pi/domain`).

**This version (0.1):**

- **Sign-in** with the customer account (Keycloak realm `pi-customers`, client `pi-customer-mobile`, PKCE).
- **My properties**, each with where its inspection stands. Jobs and reports open offline once loaded.
- **The Property Health Report:**
  - the decision signal and confidence band;
  - repairs as an INR estimate range;
  - what was covered, system by system ("not assessed is not passed");
  - findings, most serious first.
- **Each finding:**
  - how it is known, where the issue stands, the confidence and professional review, kept as separate items;
  - the recommendation, the estimate with its basis, the reasoning and the evidence list.
- **Report PDF** to save, print or send.
- **The Passport:** every record says how it is known; owner-reported records are never shown as verified.
- **Notifications** ("inspection scheduled", "report ready") open the property, in builds with an Expo project id.
- **Settings:** your phones (remove a lost one), the privacy policy, sign out, and account deletion in the app
  (required by both stores; it uses the same privacy flow as the website).

**Next:** adding a property and booking and paying for an inspection in the app, document upload, evidence photos,
the assistant. Until then the app links to the website for adding a property.

## Sample mode

Without `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_OIDC_ISSUER` the app needs no server or sign-in and shows the labelled
sample property from `@pi/domain/sample`. An APK built by CI with empty inputs is in sample mode.

## Try it on a phone without any account

Actions → **Mobile · Android APK** → Run workflow → app `customer` (leave the addresses empty for sample mode), then
install the `.apk` from the `pi-customer-android` artifact. Debug-signed, for testing only.

| Setting | Meaning |
|---|---|
| `EXPO_PUBLIC_API_URL` | The API, e.g. `https://api.example.com` |
| `EXPO_PUBLIC_OIDC_ISSUER` | The customers realm, e.g. `https://auth.example.com/realms/pi-customers` |
| `EXPO_PUBLIC_OIDC_CLIENT_ID` | `pi-customer-mobile` (default) |
| `EXPO_PUBLIC_WEBSITE_URL` | The customer website (privacy policy, adding a property until the app does it) |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | Expo project id for notifications; empty means no notifications |

Develop with `pnpm --filter @pi/mobile-customer android` (a development build; Expo Go cannot finish sign-in), then
`pnpm dev:customer-app`. The bundle id `com.propertyintelligence.app` is a placeholder for the owner to confirm.
