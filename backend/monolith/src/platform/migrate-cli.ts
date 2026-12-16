import { databaseUrls, envName, openDatabases } from "./databases.ts";

/** Applies every area's migrations to its database (DATABASE_URL_<AREA>, or DATABASE_URL for all). */
const env = (name: string) => process.env[name]?.trim() || null;
const { urls, missing } = databaseUrls(env, env("DATABASE_URL"));
if (!urls) {
  console.error(`Set DATABASE_URL, or a URL per area: ${missing.map(envName).join(", ")}`);
  process.exit(1);
}
const databases = openDatabases(urls);
try {
  const applied = await databases.migrate();
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Databases are up to date.");
} finally {
  await databases.close();
}
