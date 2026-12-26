#!/bin/sh
# Starts Redis (ADR-007) with one login per user of it, as every audience has its own database and Keycloak (ADR-005):
# a website reads only its own sessions, the API only its counters and cache. Also used by docker compose and CI.
#   REDIS_PASSWORD_API, _CUSTOMERS, _WORKFORCE, _PARTNERS, _STUDIO   a login is made only when its password is set
#   REDIS_MAXMEMORY                                                  256mb
# When memory runs out, what would have ended first is dropped first: the cache, then the counters, then the oldest sessions.
set -eu
umask 077
acl=/tmp/users.acl
echo "user default off" > "$acl"
login() { # name, password, rights
  [ -n "$2" ] || return 0
  printf 'user %s on #%s resetchannels %s\n' "$1" "$(printf %s "$2" | sha256sum | cut -d' ' -f1)" "$3" >> "$acl"
}
sessions="+@connection +get +set +del +eval"
login customers "${REDIS_PASSWORD_CUSTOMERS:-}" "~pi:session:pi_customer:* ~pi:session:pi_customer_v0:* $sessions"
login studio "${REDIS_PASSWORD_STUDIO:-}" "~pi:session:pi_studio:* $sessions"
login workforce "${REDIS_PASSWORD_WORKFORCE:-}" "~pi:session:pi_staff:* $sessions"
login partners "${REDIS_PASSWORD_PARTNERS:-}" "~pi:session:pi_partner:* $sessions"
login api "${REDIS_PASSWORD_API:-}" "~pi:limit:* ~pi:cache:* +@connection +info +get +set +del +incr +incrby +expire +pexpire"
unset REDIS_PASSWORD_API REDIS_PASSWORD_CUSTOMERS REDIS_PASSWORD_WORKFORCE REDIS_PASSWORD_PARTNERS REDIS_PASSWORD_STUDIO
# Written to disk every second, so a restart does not sign everybody out.
exec redis-server --port "${REDIS_PORT:-6379}" --dir "${REDIS_DIR:-/data}" --aclfile "$acl" --appendonly yes --appendfsync everysec --save "" \
  --maxmemory "${REDIS_MAXMEMORY:-256mb}" --maxmemory-policy volatile-ttl
