// The database changes the service applies at start: the Studio's and the catalogue's, which are the monolith's own files
// (both use the same tables, ADR-006), and the few of the service itself.
import { cpSync } from "node:fs";

for (const area of ["design", "catalog"]) cpSync(new URL(`../../monolith/migrations/${area}`, import.meta.url), new URL(`dist/backend/monolith/migrations/${area}`, import.meta.url), { recursive: true });
cpSync(new URL("migrations", import.meta.url), new URL("dist/backend/microservices/design-service/migrations", import.meta.url), { recursive: true });
