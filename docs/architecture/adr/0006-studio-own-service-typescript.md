# ADR-006: The Design Studio gets its own backend service, in TypeScript

Date: 25 Dec 2026. Status: accepted (product owner). Changes SSOT 137.18, which placed the Studio's AI work on the Python AI platform.

## Context

The Studio is a separate application with its own website (`frontend/studio`), database area (`design`, ADR-005) and image worker (`workers/render`). Its API is still part of the monolith. The owner wants it to be usable as a separate application.

About 4,600 lines of rules (what fits where, rooms, parts, finishes, lights) are written in TypeScript in `packages/domain`, and the website and the API run the same files.

## Decision

1. **Own service.** The Studio's API becomes `design-service`, deployed, updated and switched off by itself. This is step 6 of `docs/architecture/microservices-plan.md`; until then the monolith serves it, closed (`STUDIO_ENABLED`).
2. **TypeScript (Node.js).** It uses `packages/domain` as it is. The rules are never written a second time in another language.
3. **Same repository, same customer account.** The customers' realm signs people in to both applications.
4. **Four narrow connections** to the rest: the property report (only with the owner's agreement), the cost library and product catalogue (read only), maker quotes (makers never get the plan, the design's name, the customer or the estimate), and account export and deletion. When one of them is down, the Studio works on without it.

## As built (26 Dec 2026)

`backend/microservices/design-service` compiles in the monolith's `modules/design` and `modules/catalog`, as every TypeScript service compiles in `packages/domain`. It adds only what connects them (`src/peers.ts`) and the events. A change to the Studio is made once, in the monolith's modules, and both run it. When the monolith is retired, those two folders move into the service.

What happens while a connection is away: the property report's notes are missing from the design, which otherwise works; the parts list answers "not available" instead of showing no prices; a design cannot be deleted, because makers might be quoting on it; the chat works by its rules. For a request to makers, document-service sends the rates with its question, so that the two never wait for each other.

## Alternatives

- **Python on the AI service (SSOT 137.18).** The Studio calls existing AI services over HTTPS, which needs no Python. It would mean a second copy of the rules. If we run a model of our own one day, that model can be a small Python service which the Studio calls.
- **A separate repository.** It would split the shared rules and the shared sign-in.

## Consequences

- One set of rules for the website, the monolith and the service.
- The monolith's `design` module can move across largely as it is; the work is in the four connections.
- Going back: the gateway sends the `design` group to the monolith again. Both use the same tables, so no data is converted.

## Also used for (26 Dec 2026)

`account-service`, for the same reason: the rules for unused accounts and the archive are new, exist once, and are TypeScript. What such a service needs besides the module is in `backend/monolith/src/platform/service-kit.ts`.
