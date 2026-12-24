/**
 * Staff accounts in the identity provider (ADR-004), behind a port: Keycloak's admin REST API, used with the
 * pi-staff-admin client (client credentials). That client may only manage users of the staff realm. Its secret
 * comes from the environment, never the repository. Without it the admin page explains how to set it up.
 */
import { STAFF_ROLES, type StaffRole } from "../domain/access.ts";
import { staffRoles, type Invite, type StaffAccount } from "../domain/staff.ts";

export class StaffDirectoryNotConfigured extends Error {
  constructor() {
    super("Staff accounts are not connected to Keycloak. Set STAFF_ADMIN_CLIENT_SECRET (see devops/keycloak/README.md).");
  }
}

export class StaffDirectoryError extends Error {}

export interface StaffDirectory {
  readonly configured: boolean;
  list(): Promise<StaffAccount[]>;
  /** Creates the account with its roles and emails the set-up link. `emailSent` is false when Keycloak has no mail server. */
  invite(invite: Invite): Promise<{ account: StaffAccount; emailSent: boolean }>;
  resendInvite(id: string): Promise<boolean>;
  setRoles(id: string, roles: StaffRole[]): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
}

export class NotConfiguredStaffDirectory implements StaffDirectory {
  readonly configured = false;
  private fail(): never {
    throw new StaffDirectoryNotConfigured();
  }
  list(): Promise<StaffAccount[]> { return this.fail(); }
  invite(): Promise<{ account: StaffAccount; emailSent: boolean }> { return this.fail(); }
  resendInvite(): Promise<boolean> { return this.fail(); }
  setRoles(): Promise<void> { return this.fail(); }
  setEnabled(): Promise<void> { return this.fail(); }
}

/** In memory, for tests and demos without Keycloak. */
export class MemoryStaffDirectory implements StaffDirectory {
  readonly configured = true;
  private accounts: StaffAccount[];
  constructor(accounts: StaffAccount[] = []) {
    this.accounts = accounts;
  }
  async list() {
    return this.accounts.map((a) => ({ ...a, roles: [...a.roles] }));
  }
  async invite(i: Invite) {
    const account: StaffAccount = { id: `staff-${this.accounts.length + 1}`, email: i.email.trim().toLowerCase(), firstName: i.firstName.trim(), lastName: i.lastName.trim(),
      roles: staffRoles(i.roles), enabled: true, invitePending: true, createdAt: new Date().toISOString() };
    this.accounts.push(account);
    return { account, emailSent: false };
  }
  async resendInvite() {
    return false;
  }
  async setRoles(id: string, roles: StaffRole[]) {
    this.accounts = this.accounts.map((a) => (a.id === id ? { ...a, roles: [...roles] } : a));
  }
  async setEnabled(id: string, enabled: boolean) {
    this.accounts = this.accounts.map((a) => (a.id === id ? { ...a, enabled } : a));
  }
}

type KcUser = { id: string; email?: string; username: string; firstName?: string; lastName?: string; enabled: boolean; requiredActions?: string[]; createdTimestamp?: number };
type KcRole = { id: string; name: string };

/** The set-up email asks for a password and an authenticator app (the realm's policy for staff). */
const INVITE_ACTIONS = ["UPDATE_PASSWORD", "CONFIGURE_TOTP"];
const INVITE_LIFESPAN_SECONDS = 7 * 24 * 3600;

export class KeycloakStaffDirectory implements StaffDirectory {
  readonly configured = true;
  private token: { value: string; until: number } | null = null;
  private readonly cfg: { baseUrl: string; realm: string; clientId: string; clientSecret: string };
  private readonly http: typeof fetch;

  constructor(cfg: { baseUrl: string; realm: string; clientId: string; clientSecret: string }, http: typeof fetch = fetch) {
    this.cfg = cfg;
    this.http = http;
  }

  private async fetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.http(url, { ...init, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new StaffDirectoryError("Keycloak did not answer. Try again in a moment.");
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.until) return this.token.value;
    const res = await this.fetch(`${this.cfg.baseUrl}/realms/${encodeURIComponent(this.cfg.realm)}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret }),
    });
    if (!res.ok) throw new StaffDirectoryError(`Keycloak refused the staff-admin client (${res.status}). Check STAFF_ADMIN_CLIENT_SECRET.`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, until: Date.now() + Math.max(10, body.expires_in - 30) * 1000 };
    return body.access_token;
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    const res = await this.fetch(`${this.cfg.baseUrl}/admin/realms/${encodeURIComponent(this.cfg.realm)}${path}`, {
      method,
      headers: { authorization: `Bearer ${await this.accessToken()}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (res.status === 409) throw new StaffDirectoryError("This email already has a staff account.");
    if (!res.ok) throw new StaffDirectoryError(`Keycloak answered ${res.status} to ${method} ${path.split("?")[0]}.`);
    return res;
  }

  private async realmRoles(): Promise<KcRole[]> {
    const all = (await (await this.call("GET", "/roles?briefRepresentation=true")).json()) as KcRole[];
    return all.filter((r) => (STAFF_ROLES as readonly string[]).includes(r.name));
  }

  async list(): Promise<StaffAccount[]> {
    const users = (await (await this.call("GET", "/users?max=1000&briefRepresentation=false")).json()) as KcUser[];
    // One call per role instead of one per user.
    const holders = new Map<string, StaffRole[]>();
    for (const role of STAFF_ROLES) {
      const members = (await (await this.call("GET", `/roles/${encodeURIComponent(role)}/users?max=1000&briefRepresentation=true`)).json()) as { id: string }[];
      for (const m of members) holders.set(m.id, [...(holders.get(m.id) ?? []), role]);
    }
    return users
      .filter((u) => !u.username.startsWith("service-account-"))
      .map((u) => ({
        id: u.id, email: u.email ?? u.username, firstName: u.firstName ?? "", lastName: u.lastName ?? "",
        roles: staffRoles(holders.get(u.id) ?? []), enabled: u.enabled,
        invitePending: (u.requiredActions ?? []).some((a) => INVITE_ACTIONS.includes(a)),
        createdAt: u.createdTimestamp ? new Date(u.createdTimestamp).toISOString() : null,
      }))
      .sort((a, b) => a.email.localeCompare(b.email));
  }

  async invite(i: Invite) {
    const email = i.email.trim().toLowerCase();
    const created = await this.call("POST", "/users", {
      username: email, email, firstName: i.firstName.trim(), lastName: i.lastName.trim(), enabled: true, emailVerified: true, requiredActions: INVITE_ACTIONS,
    });
    const id = created.headers.get("location")?.split("/").pop();
    if (!id) throw new StaffDirectoryError("Keycloak did not return the new account's id.");
    const roles = staffRoles(i.roles);
    await this.addRoles(id, roles);
    const emailSent = await this.resendInvite(id);
    return { account: { id, email, firstName: i.firstName.trim(), lastName: i.lastName.trim(), roles, enabled: true, invitePending: true, createdAt: new Date().toISOString() }, emailSent };
  }

  async resendInvite(id: string): Promise<boolean> {
    try {
      await this.call("PUT", `/users/${encodeURIComponent(id)}/execute-actions-email?lifespan=${INVITE_LIFESPAN_SECONDS}`, INVITE_ACTIONS);
      return true;
    } catch {
      // Usually no mail server in the realm yet: the admin shares the sign-in link another way.
      return false;
    }
  }

  private async addRoles(id: string, roles: StaffRole[]) {
    if (roles.length === 0) return;
    const known = await this.realmRoles();
    await this.call("POST", `/users/${encodeURIComponent(id)}/role-mappings/realm`, known.filter((r) => roles.includes(r.name as StaffRole)));
  }

  async setRoles(id: string, roles: StaffRole[]) {
    const current = (await (await this.call("GET", `/users/${encodeURIComponent(id)}/role-mappings/realm`)).json()) as KcRole[];
    const known = await this.realmRoles();
    const remove = current.filter((r) => (STAFF_ROLES as readonly string[]).includes(r.name) && !roles.includes(r.name as StaffRole));
    const add = known.filter((r) => roles.includes(r.name as StaffRole) && !current.some((c) => c.name === r.name));
    if (add.length) await this.call("POST", `/users/${encodeURIComponent(id)}/role-mappings/realm`, add);
    if (remove.length) await this.call("DELETE", `/users/${encodeURIComponent(id)}/role-mappings/realm`, remove);
  }

  async setEnabled(id: string, enabled: boolean) {
    await this.call("PUT", `/users/${encodeURIComponent(id)}`, { enabled });
    // Disabling also ends the person's open sessions, so access stops now, not at the next token refresh.
    if (!enabled) await this.call("POST", `/users/${encodeURIComponent(id)}/logout`);
  }
}
