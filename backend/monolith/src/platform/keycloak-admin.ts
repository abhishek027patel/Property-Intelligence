/**
 * Keycloak's admin REST API with one realm's own client (client credentials). Such a client may only manage the users of
 * its realm; its secret comes from the environment, never the repository.
 */
export class KeycloakAdminError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
  }
}

export type KeycloakAdminConfig = { baseUrl: string; realm: string; clientId: string; clientSecret: string };

export class KeycloakAdmin {
  private token: { value: string; until: number } | null = null;
  private readonly cfg: KeycloakAdminConfig;
  private readonly secretName: string;
  private readonly http: typeof fetch;

  /** `secretName`: the setting to check when Keycloak refuses the client. */
  constructor(cfg: KeycloakAdminConfig, secretName: string, http: typeof fetch = fetch) {
    this.cfg = cfg;
    this.secretName = secretName;
    this.http = http;
  }

  private async fetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.http(url, { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new KeycloakAdminError("Keycloak did not answer. Try again in a moment.");
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.until) return this.token.value;
    const res = await this.fetch(`${this.cfg.baseUrl}/realms/${encodeURIComponent(this.cfg.realm)}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret }),
    });
    if (!res.ok) throw new KeycloakAdminError(`Keycloak refused the client ${this.cfg.clientId} (${res.status}). Check ${this.secretName}.`, res.status);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, until: Date.now() + Math.max(10, body.expires_in - 30) * 1000 };
    return body.access_token;
  }

  async call(method: string, path: string, body?: unknown): Promise<Response> {
    const res = await this.fetch(`${this.cfg.baseUrl}/admin/realms/${encodeURIComponent(this.cfg.realm)}${path}`, {
      method,
      headers: { authorization: `Bearer ${await this.accessToken()}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw new KeycloakAdminError(`Keycloak answered ${res.status} to ${method} ${path.split("?")[0]}.`, res.status);
    return res;
  }
}

/** Removes the sign-in of somebody whose data was deleted. One realm for customers, one for vendors. */
export type SignInRemover = { remove(id: string): Promise<void> };

export const keycloakRemover = (admin: KeycloakAdmin): SignInRemover => ({
  async remove(id) {
    try {
      await admin.call("DELETE", `/users/${encodeURIComponent(id)}`);
    } catch (e) {
      if (!(e instanceof KeycloakAdminError && e.status === 404)) throw e; // already gone is what we want
    }
  },
});
