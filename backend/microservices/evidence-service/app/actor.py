"""The caller, as the gateway passes it (X-Actor-*). With AUTH_MODE=oidc the gateway sets these from a verified Keycloak
token and drops anything the client sent, so this service must only be reachable through the gateway."""
from dataclasses import dataclass

from fastapi import HTTPException, Request

from .access import GRANTS, can


@dataclass(frozen=True)
class Actor:
    id: str
    name: str
    email: str | None
    roles: list[str]

    def can(self, permission: str) -> bool:
        return can(self.roles, permission)

    def can_any(self, *permissions: str) -> bool:
        return any(self.can(p) for p in permissions)


def current_actor(request: Request) -> Actor:
    actor_id = request.headers.get("x-actor-id", "").strip()
    roles = [r.strip() for r in request.headers.get("x-actor-role", "").split(",") if r.strip() in GRANTS]
    if not actor_id or not roles:
        raise HTTPException(status_code=401, detail="Sign in required")
    email = request.headers.get("x-actor-email", "").strip() or None
    return Actor(id=actor_id, name=request.headers.get("x-actor-name", "").strip(), email=email, roles=roles)
