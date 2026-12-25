// The operations a service implements, as the parity check reads them from the source, and a gateway configuration that
// sends each of them to its service (nothing falls back to the monolith, so a missing one shows as 404).
//   node operations.mjs gateway > appsettings.json
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function implementedOps() {
  return JSON.parse(execFileSync("node", [join(root, "scripts", "parity.mjs"), "--implemented"], { encoding: "utf8" }));
}

if (process.argv[2] === "gateway") {
  const app = JSON.parse(readFileSync(join(root, "gateway", "appsettings.json"), "utf8"));
  const spec = JSON.parse(readFileSync(join(root, "routes.json"), "utf8"));
  const cluster = new Map(spec.operations.map((o) => [o.op, o.cluster]));
  app.Platform = { Live: true };
  app.ReverseProxy.Routes = Object.fromEntries(implementedOps().filter((op) => cluster.get(op) !== "gateway").map((op, i) => {
    const [method, path] = op.split(" ");
    return [`r${i}`, { ClusterId: cluster.get(op), Order: 10, Match: { Path: path, Methods: [method] } }];
  }));
  console.log(JSON.stringify(app, null, 2));
}
