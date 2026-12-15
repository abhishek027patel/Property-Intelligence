import { Router, type Request } from "express";
import { z } from "zod";
import { STAFF_ROLES } from "../../domain/access.ts";
import { enabledChangeProblem, inviteProblems, roleChangeProblem, staffRoles } from "../../domain/staff.ts";
import { parse, requirePermission, type Actor } from "../../http/middleware.ts";
import { ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import { NotConfiguredStaffDirectory, StaffDirectoryError, StaffDirectoryNotConfigured, type StaffDirectory } from "../../platform/staff-directory.ts";

const inviteSchema = z.object({
  email: z.string().trim().max(254),
  firstName: z.string().trim().max(60),
  lastName: z.string().trim().max(60).default(""),
  roles: z.array(z.string()).max(STAFF_ROLES.length),
});
const rolesSchema = z.object({ roles: z.array(z.string()).max(STAFF_ROLES.length) });
const enabledSchema = z.object({ enabled: z.boolean() });

/**
 * Admin · Staff (SSOT 140.4 "users, invitations, roles"): invite staff, change their roles, disable or enable them.
 * Accounts live in Keycloak; the rules in packages/domain/src/staff.ts stop anyone locking the platform out.
 */
export function staffRouter(deps: { directory?: StaffDirectory }) {
  const router = Router();
  const directory = deps.directory ?? new NotConfiguredStaffDirectory();

  /** Keycloak problems become plain answers: 503 when not connected, 502 when it refuses. */
  async function call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      if (e instanceof StaffDirectoryNotConfigured) throw new ProblemError(503, "not-configured", "Staff accounts are not connected", e.message);
      if (e instanceof StaffDirectoryError) throw new ProblemError(502, "identity-provider", "The sign-in service refused the change", e.message);
      throw e;
    }
  }
  const id = (req: Request) => String(req.params.staffId ?? "");

  router.get("/v1/admin/staff", requirePermission("staff.manage"), async (_req, res) => {
    res.json(await call(() => directory.list()));
  });

  router.post("/v1/admin/staff", requirePermission("staff.manage"), async (req, res) => {
    const body = parse(inviteSchema, req.body);
    const problems = inviteProblems(body, await call(() => directory.list()));
    if (problems.length) throw new ProblemError(422, "invalid-invite", "The invitation is not valid", problems[0], problems.map((message) => ({ field: "invite", code: "invalid", message })));
    const result = await call(() => directory.invite(body));
    auditDetail(res, { action: "Staff member invited", entityType: "staff", entityId: result.account.id, after: { email: result.account.email, roles: result.account.roles } });
    res.status(201).json(result);
  });

  router.put("/v1/admin/staff/:staffId/roles", requirePermission("staff.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const { roles } = parse(rolesSchema, req.body);
    const accounts = await call(() => directory.list());
    const reason = roleChangeProblem(accounts, actor.id, id(req), roles);
    if (reason) throw new ProblemError(409, "staff-change-refused", "This change is not allowed", reason);
    const before = accounts.find((a) => a.id === id(req))?.roles ?? [];
    await call(() => directory.setRoles(id(req), staffRoles(roles)));
    auditDetail(res, { action: "Staff roles changed", entityType: "staff", entityId: id(req), before: { roles: before }, after: { roles: staffRoles(roles) } });
    res.json({ id: id(req), roles: staffRoles(roles) });
  });

  router.put("/v1/admin/staff/:staffId/enabled", requirePermission("staff.manage"), async (req, res) => {
    const actor = res.locals.actor as Actor;
    const { enabled } = parse(enabledSchema, req.body);
    const reason = enabledChangeProblem(await call(() => directory.list()), actor.id, id(req), enabled);
    if (reason) throw new ProblemError(409, "staff-change-refused", "This change is not allowed", reason);
    await call(() => directory.setEnabled(id(req), enabled));
    auditDetail(res, { action: enabled ? "Staff account enabled" : "Staff account disabled", entityType: "staff", entityId: id(req), after: { enabled } });
    res.json({ id: id(req), enabled });
  });

  router.post("/v1/admin/staff/:staffId/invite", requirePermission("staff.manage"), async (req, res) => {
    const account = (await call(() => directory.list())).find((a) => a.id === id(req));
    if (!account) throw new ProblemError(404, "not-found", "Not found", "There is no such staff account.");
    const emailSent = await call(() => directory.resendInvite(id(req)));
    auditDetail(res, { action: "Staff invitation sent again", entityType: "staff", entityId: id(req), after: { emailSent } });
    res.json({ emailSent });
  });

  return router;
}
