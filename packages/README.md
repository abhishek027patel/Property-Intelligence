# Shared packages

TypeScript that more than one app imports. Next.js apps compile them from source (`transpilePackages`); the API compiles `@pi/domain` in.

| Package | Used by | What |
|---|---|---|
| [`domain`](domain) · `@pi/domain` | All three frontends, the API | Types and pure business rules, with tests. **Rules live here, never in an app.** |
| [`web-auth`](web-auth) · `@pi/web-auth` | All three frontends | Browser sign-in (OIDC + PKCE) and the API client, including the shared customer endpoints |

Add a package only when a second app actually needs it.
