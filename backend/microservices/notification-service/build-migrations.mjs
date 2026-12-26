// The database changes the service applies at start.
import { cpSync } from "node:fs";

cpSync(new URL("migrations", import.meta.url), new URL("dist/backend/microservices/notification-service/migrations", import.meta.url), { recursive: true });
