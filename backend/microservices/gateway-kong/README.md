# Kong gateway option

An alternative to the YARP gateway (`../gateway`) for the microservices stack, with the same routes and checks:
correlation id, 600 requests/minute per IP, time limits, 1 MB body limit, `Idempotency-Key` on POST/PUT, and the
development `X-Actor-Role` check. Configuration is one declarative file (`kong.yml`, DB-less), so there is no
Kong database to run.

```bash
# Kong on port 8000 (YARP stays on 8080, so both can run side by side)
docker compose -f backend/microservices/docker-compose.yml --profile kong up --build
curl -H "X-Actor-Role: operations" http://localhost:8000/v1/ops/jobs
```

Change routes or plugins in `kong.yml`; CI parses it and runs the request checks against a real Kong.

## When to choose which

| | YARP (default) | Kong |
|---|---|---|
| What it is | A .NET library: the gateway is our own small ASP.NET app | A ready-made gateway (NGINX/OpenResty), configured in YAML |
| Custom logic | C# in `Program.cs` | Plugins; small Lua snippets (`pre-function`) |
| Sign-in (Keycloak tokens) | Can verify tokens itself (ASP.NET JWT bearer) | Open-source Kong has no OpenID Connect plugin; tokens pass through and the services verify them (the monolith already does) |
| Extras | — | Plugin ecosystem: key auth, ACLs, request transformation, Prometheus metrics, partner API keys |
| Licence and updates | MIT, Microsoft-maintained | **Open-source Kong is frozen at 3.9.x** (Apache 2.0). Newer releases need Kong Enterprise/Konnect. |

Recommendation: keep **YARP** as the default gateway. Use Kong where its plugins help (for example
partner APIs with keys and quotas later, SSOT 44). Before production on Kong, decide between the frozen
open-source 3.9 line and a paid Kong licence, because the open-source line no longer gets new releases.
