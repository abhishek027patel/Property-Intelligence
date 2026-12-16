#!/usr/bin/env sh
# Create a staff user in the local Keycloak (devops/docker/compose.yaml, profile "identity").
#   devops/keycloak/create-staff-user.sh asha@example.test qa
# Roles: operations, qa, inspector_lead, inspector, platform_admin, security_admin (comma-separated for several).
# The user sets a password and an authenticator app (MFA) at first sign-in. Nothing is stored in the repository.
set -eu
EMAIL="${1:?usage: create-staff-user.sh <email> <role[,role]>}"
ROLES="${2:?usage: create-staff-user.sh <email> <role[,role]>}"
: "${KEYCLOAK_ADMIN_PASSWORD:?set KEYCLOAK_ADMIN_PASSWORD (the one you started Keycloak with)}"
COMPOSE="docker compose -f devops/docker/compose.yaml --profile identity"
KC="$COMPOSE exec -T keycloak-staff /opt/keycloak/bin/kcadm.sh"

$KC config credentials --server http://localhost:8080 --realm master --user "${KEYCLOAK_ADMIN_USER:-admin}" --password "$KEYCLOAK_ADMIN_PASSWORD" >/dev/null
$KC create users -r pi-staff -s username="$EMAIL" -s email="$EMAIL" -s enabled=true -s 'requiredActions=["UPDATE_PASSWORD","CONFIGURE_TOTP"]' >/dev/null
TEMP="$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')"
$KC set-password -r pi-staff --username "$EMAIL" --new-password "$TEMP" --temporary >/dev/null
for ROLE in $(echo "$ROLES" | tr ',' ' '); do
  $KC add-roles -r pi-staff --uusername "$EMAIL" --rolename "$ROLE" >/dev/null
done
echo "Created $EMAIL in realm pi-staff with roles: $ROLES"
echo "One-time password (shown once, change at first sign-in): $TEMP"
