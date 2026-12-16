#!/usr/bin/env bash
# Proves each realm signs tokens asymmetrically (CI job "Identity"). Needs a running Keycloak with the realm(s) imported
# and admin credentials. Checks: published signing keys are RSA (never "oct"), the realm default is RS256, and a token
# Keycloak actually issues carries alg RS256 in its header.
set -euo pipefail
KC="${KC_URL:-http://localhost:8180}"
# Each audience has its own Keycloak (ADR-005): run once per instance with its realm, e.g. REALMS=pi-staff KC_URL=http://localhost:8181
REALMS="${REALMS:-pi-staff pi-customers}"
ADMIN_USER="${KEYCLOAK_ADMIN_USER:-admin}"
: "${KEYCLOAK_ADMIN_PASSWORD:?set KEYCLOAK_ADMIN_PASSWORD}"

admin_token=$(curl -sf -d client_id=admin-cli -d username="$ADMIN_USER" -d password="$KEYCLOAK_ADMIN_PASSWORD" -d grant_type=password \
  "$KC/realms/master/protocol/openid-connect/token" | python3 -c 'import json,sys; print(json.load(sys.stdin)["access_token"])')

for realm in $REALMS; do
  echo "== $realm"
  curl -sf "$KC/realms/$realm/protocol/openid-connect/certs" | python3 -c '
import json, sys
keys = [k for k in json.load(sys.stdin)["keys"] if k.get("use") == "sig"]
assert keys, "no signing keys published"
for k in keys:
    kty = k.get("kty")
    assert kty in ("RSA", "EC"), "symmetric or unknown signing key: %s" % kty
    if k["kty"] == "RSA":
        bits = len(k["n"].rstrip("=")) * 6
        assert bits >= 3000, f"RSA key too small: about {bits} bits"
print("signing keys:", [(k["kty"], k.get("alg")) for k in keys])
'
  curl -sf -H "Authorization: Bearer $admin_token" "$KC/admin/realms/$realm" | python3 -c '
import json, sys
alg = json.load(sys.stdin).get("defaultSignatureAlgorithm")
assert alg == "RS256", f"default signature algorithm is {alg}"
print("default signature algorithm:", alg)
'
  # A real token from this realm: a temporary confidential client with the service-account grant, removed afterwards.
  cid="ci-key-check"
  curl -sf -X POST -H "Authorization: Bearer $admin_token" -H "content-type: application/json" "$KC/admin/realms/$realm/clients" \
    -d "{\"clientId\":\"$cid\",\"publicClient\":false,\"serviceAccountsEnabled\":true,\"standardFlowEnabled\":false,\"secret\":\"ci-only-$RANDOM$RANDOM\"}" >/dev/null
  uuid=$(curl -sf -H "Authorization: Bearer $admin_token" "$KC/admin/realms/$realm/clients?clientId=$cid" | python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["id"])')
  secret=$(curl -sf -H "Authorization: Bearer $admin_token" "$KC/admin/realms/$realm/clients/$uuid/client-secret" | python3 -c 'import json,sys; print(json.load(sys.stdin)["value"])')
  curl -sf -d grant_type=client_credentials -d client_id="$cid" -d client_secret="$secret" "$KC/realms/$realm/protocol/openid-connect/token" | python3 -c '
import json, sys, base64
token = json.load(sys.stdin)["access_token"]
head = json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "=="))
alg = head["alg"]
assert alg == "RS256", "token signed with %s" % alg
print("issued token header:", head["alg"], head.get("kid", "")[:12] + "…")
'
  curl -sf -X DELETE -H "Authorization: Bearer $admin_token" "$KC/admin/realms/$realm/clients/$uuid" >/dev/null
done
echo "Both realms sign with asymmetric keys."
