# Design Studio (web)

The standalone, chat-first Design Studio (SSOT 137). Port 3004. **Switched off** until the owner opens it.

- **The switch:** `STUDIO_ENABLED=true` on this app's server *and* on the API. Until then every address answers 404 (`proxy.ts`), except `/healthz`. No new build is needed to open it. It is always on in development.
- **Screens:** the start screen (one prompt box, every past design beside it) and the design (chat, versions, a plan drawn to scale from the design's data).
- **Chat:** simple requests are done by fixed rules (`@pi/domain/design-requests`), free and at once. Everything else goes to the API's design assistant, which asks the configured AI model once its evaluation has passed. Until then the rules do what they can and the screen says AI is not connected. What was not done is always said.
- **To try the AI path locally:** start the API with `AI_ALLOW_UNEVALUATED=true` and `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` (or `LLM_BASE_URL` for a local model such as Ollama).
- **Versions:** every change is a saved version. Opening one never generates anything again; going back to an old one makes a new version, so nothing is lost.
- **Sign-in:** the same customer account as Property Intelligence (realm `pi-customers`), through this app's `/bff` route.
- **Without `NEXT_PUBLIC_API_URL`:** sample mode. Everything works, but designs live in the browser tab only, and the screen says so.
- **Without `NEXT_PUBLIC_OIDC_ISSUER`:** a development customer through `X-Actor-*` headers, which only an API running with `AUTH_MODE=dev-header` accepts.

```bash
pnpm dev:studio                                           # http://localhost:3004, sample mode
STUDIO_ENABLED=true pnpm --filter @pi/backend-monolith dev  # the API with designs on
NEXT_PUBLIC_API_URL=http://localhost:8080 pnpm dev:studio
```
