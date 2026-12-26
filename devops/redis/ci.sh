#!/bin/sh
# A throw-away Redis for tests, started the way it runs in the cluster. The passwords are for tests only.
set -eu
docker run -d --name redis -p 6379:6379 --user 999:999 --read-only --tmpfs /tmp:uid=999 --tmpfs /data:uid=999 -v "$PWD/devops/kubernetes/components/redis/start.sh:/scripts/start.sh:ro" \
  -e REDIS_PASSWORD_API=ci-only-api -e REDIS_PASSWORD_CUSTOMERS=ci-only-customers -e REDIS_PASSWORD_WORKFORCE=ci-only-workforce -e REDIS_PASSWORD_PARTNERS=ci-only-partners \
  redis:8-alpine sh /scripts/start.sh
for i in $(seq 1 30); do docker exec redis redis-cli --user api --pass ci-only-api ping 2>/dev/null | grep -q PONG && exit 0; sleep 1; done
docker logs redis; exit 1
