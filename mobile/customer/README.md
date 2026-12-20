# Property Intelligence for customers (Android and iOS)

The customer app (SSOT 141.4). Expo SDK 58 + React Native, sharing `@pi/mobile-kit` with the inspector app, the
customer API client with the websites (`@pi/web-auth/customer`), and the rules with everyone (`@pi/domain`).

**This version (0.6):**

- **Sign-in** with the customer account (Keycloak realm `pi-customers`, client `pi-customer-mobile`, PKCE).
- **Add a property** with the same choices and confirmation as the websites (`@pi/domain/intake`).
- **Book an inspection:** the admin's products and city prices, offers, a coupon the API checks before it counts, a
  preferred date (in India's calendar), access details, WhatsApp updates by opt-in, and the terms when a new version
  needs accepting.
- **Pay online:** the payment provider's page opens in the phone's browser; the app never sees card details.
- **My properties**, each with where its inspection stands; screens open offline once loaded.
- **The Property Health Report:**
  - the decision signal and confidence band;
  - repairs as an INR estimate range;
  - what was covered, system by system ("not assessed is not passed");
  - findings, most serious first.
- **Each finding:**
  - how it is known, where the issue stands, the confidence and professional review, kept as separate items;
  - the recommendation, the estimate with its basis and the reasoning;
  - the evidence with its photos, fetched with the customer's token into the phone's cache.
- **Documents:** upload PDF, JPEG or PNG from the phone (SHA-256 checked by the server), see each document's status,
  what is usually needed and not received yet, and summaries staff have accepted. Not a title guarantee.
- **Ask about this property:** answers from the property's own records, with where they come from, how well
  supported and how sure they are.
- **Report PDF** to save, print or send.
- **The Passport**, where every record says how it is known. Add repairs, renovations, maintenance and warranties
  yourself (shown as owner reported until staff check an attached document), and withdraw your own entries.
- **Evidence** loads small thumbnails on mobile data; tap for the full photo. Inspection videos open in the phone's
  player.
- **Links** to a property on the website open the same screen in the app (with `EXPO_PUBLIC_WEBSITE_URL` set at
  build time and the website's `/.well-known` files configured). Shared Passport links stay in the browser.
- **Share the Passport** with one person for a set time through the phone's share sheet; see when it is opened and
  withdraw it. Purchase figures, contact details, quotes, photos and document files are never shared.
- **Ask for a correction** to a published Passport record; accepted corrections show on the record with the date.
- **Vendor quotes** (SSOT 37), as on the websites:
  - ask approved vendors to quote for a finding, choosing which photos to share and agreeing to what is shared;
  - compare each quote with the platform estimate, with the vendor's five states on separate lines, never one badge;
  - accept a quote (only then does the vendor get your contact details) or close the request;
  - follow the project: confirm milestones, mark invoices paid or dispute them, open invoices and completion
    evidence, confirm completion, or raise a dispute. Estimate, quote and amount paid stay separate.
- **Total cost and decision** (SSOT 11, 15, 16): enter your purchase figures (price, stamp duty, loan, maintenance,
  comparable sales) to see the cash needed now, the five-year cost, risks, what is not known yet, next steps, a
  negotiation view (only with enough comparable sales; not a valuation) and the decision record. Same rules as the
  websites (`@pi/domain/decision`).
- **Compare properties:** two to four delivered reports, measure by measure; anything missing says so.
- **Help and requests:** ask a question, complain about our service, or dispute something in a report; follow the
  replies and, for a dispute, each step and the decision.
- **Notifications** ("inspection scheduled", "report ready") open the property, in builds with an Expo project id.
- **Settings:** your phones (remove a lost one), the privacy policy, sign out, and account deletion in the app
  (required by both stores; it uses the same privacy flow as the website).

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
