"""The caller, as the gateway passes it (X-Actor-*). With AUTH_MODE=oidc the gateway sets these from a verified Keycloak
token and drops anything the client sent, so this service must only be reachable through the gateway."""
from dataclasses import dataclass

from .access import GRANTS, can


@dataclass(frozen=True)
class Actor:
    id: str
    name: str
    roles: list[str]

    def can(self, permission: str) -> bool:
        return can(self.roles, permission)


def actor_from(request) -> Actor | None:
    actor_id = request.headers.get("X-Actor-Id", "").strip()
    roles = [r.strip() for r in request.headers.get("X-Actor-Role", "").split(",") if r.strip() in GRANTS]
    if not actor_id or not roles:
        return None
    return Actor(id=actor_id, name=request.headers.get("X-Actor-Name", "").strip(), roles=roles)
