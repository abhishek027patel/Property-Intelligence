// Staff accounts (SSOT 140.4 Admin "users, invitations, roles"; ADR-004), the same as the monolith's staff module.
// Accounts live in Keycloak; the rules are a port of packages/domain/src/staff.ts (shared cases in staff.json), so
// nobody can lock the platform out of its own admin console. The pi-staff-admin client's secret comes from the
// environment (STAFF_ADMIN_CLIENT_SECRET), never the repository.
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Gateway;

public sealed record StaffAccount(string Id, string Email, string FirstName, string LastName, string[] Roles, bool Enabled, bool InvitePending, string? CreatedAt);

public sealed record StaffInvite(string Email, string FirstName, string LastName, string[] Roles);

public static class StaffRules
{
    public static readonly string[] StaffRoles = ["operations", "qa", "inspector_lead", "inspector", "platform_admin", "security_admin"];

    /// <summary>The known staff roles among these, in the platform's order.</summary>
    public static string[] Known(IEnumerable<string> values)
    {
        var set = values.ToHashSet(StringComparer.Ordinal);
        return StaffRoles.Where(set.Contains).ToArray();
    }

    /// <summary>One "@" with something before it, no spaces, at most 254 characters, a domain with an inner dot. One pass.</summary>
    public static bool IsEmail(string value)
    {
        if (value.Length == 0 || value.Length > 254 || value.Any(char.IsWhiteSpace)) return false;
        var at = value.IndexOf('@', StringComparison.Ordinal);
        if (at <= 0 || at != value.LastIndexOf('@')) return false;
        var domain = value[(at + 1)..];
        var dot = domain.LastIndexOf('.');
        return dot > 0 && dot < domain.Length - 1;
    }

    public static List<string> InviteProblems(StaffInvite invite, IReadOnlyList<StaffAccount> existing)
    {
        var problems = new List<string>();
        var email = invite.Email.Trim().ToLowerInvariant();
        if (!IsEmail(email)) problems.Add("Enter a valid email address.");
        else if (existing.Any(a => string.Equals(a.Email, email, StringComparison.OrdinalIgnoreCase))) problems.Add("This email already has a staff account.");
        var first = invite.FirstName.Trim();
        if (first.Length == 0 || first.Length > 60) problems.Add("Enter a first name (up to 60 characters).");
        if (invite.LastName.Trim().Length > 60) problems.Add("The last name can have up to 60 characters.");
        if (Known(invite.Roles).Length == 0) problems.Add("Choose at least one role.");
        if (invite.Roles.Any(r => !StaffRoles.Contains(r))) problems.Add("Unknown role.");
        return problems;
    }

    private static int ActiveAdmins(IEnumerable<StaffAccount> accounts) => accounts.Count(a => a.Enabled && a.Roles.Contains("platform_admin"));

    public static string? RoleChangeProblem(IReadOnlyList<StaffAccount> accounts, string actorId, string targetId, string[] roles)
    {
        var target = accounts.FirstOrDefault(a => a.Id == targetId);
        if (target is null) return "There is no such staff account.";
        if (roles.Any(r => !StaffRoles.Contains(r))) return "Unknown role.";
        if (Known(roles).Length == 0) return "Keep at least one role, or disable the account instead.";
        var losesAdmin = target.Roles.Contains("platform_admin") && !roles.Contains("platform_admin");
        if (losesAdmin && targetId == actorId) return "You cannot remove your own platform admin role. Ask another platform admin.";
        if (losesAdmin && target.Enabled && ActiveAdmins(accounts) <= 1) return "Keep at least one active platform admin.";
        return null;
    }

    public static string? EnabledChangeProblem(IReadOnlyList<StaffAccount> accounts, string actorId, string targetId, bool enabled)
    {
        var target = accounts.FirstOrDefault(a => a.Id == targetId);
        if (target is null) return "There is no such staff account.";
        if (!enabled && targetId == actorId) return "You cannot disable your own account.";
        if (!enabled && target.Roles.Contains("platform_admin") && target.Enabled && ActiveAdmins(accounts) <= 1) return "Keep at least one active platform admin.";
        return null;
    }
}

public sealed class StaffDirectoryNotConfiguredException() :
    Exception("Staff accounts are not connected to Keycloak. Set STAFF_ADMIN_CLIENT_SECRET (see devops/keycloak/README.md).");

public sealed class StaffDirectoryException(string message) : Exception(message);

public interface IStaffDirectory
{
    Task<IReadOnlyList<StaffAccount>> List();
    Task<(StaffAccount Account, bool EmailSent)> Invite(StaffInvite invite);
    Task<bool> ResendInvite(string id);
    Task SetRoles(string id, string[] roles);
    Task SetEnabled(string id, bool enabled);
}

public sealed class NotConfiguredStaffDirectory : IStaffDirectory
{
    public Task<IReadOnlyList<StaffAccount>> List() => throw new StaffDirectoryNotConfiguredException();
    public Task<(StaffAccount Account, bool EmailSent)> Invite(StaffInvite invite) => throw new StaffDirectoryNotConfiguredException();
    public Task<bool> ResendInvite(string id) => throw new StaffDirectoryNotConfiguredException();
    public Task SetRoles(string id, string[] roles) => throw new StaffDirectoryNotConfiguredException();
    public Task SetEnabled(string id, bool enabled) => throw new StaffDirectoryNotConfiguredException();
}

/// <summary>In memory, for tests and demos without Keycloak.</summary>
public sealed class MemoryStaffDirectory(IEnumerable<StaffAccount> initial) : IStaffDirectory
{
    private readonly List<StaffAccount> accounts = [.. initial];
    private readonly object gate = new();

    public Task<IReadOnlyList<StaffAccount>> List()
    {
        lock (gate) return Task.FromResult<IReadOnlyList<StaffAccount>>(accounts.ToList());
    }

    public Task<(StaffAccount Account, bool EmailSent)> Invite(StaffInvite invite)
    {
        lock (gate)
        {
            var account = new StaffAccount($"staff-{accounts.Count + 1}", invite.Email.Trim().ToLowerInvariant(), invite.FirstName.Trim(), invite.LastName.Trim(),
                StaffRules.Known(invite.Roles), true, true, Audit.Format(DateTimeOffset.UtcNow));
            accounts.Add(account);
            return Task.FromResult((account, false));
        }
    }

    public Task<bool> ResendInvite(string id) => Task.FromResult(false);

    public Task SetRoles(string id, string[] roles)
    {
        lock (gate) Replace(id, a => a with { Roles = StaffRules.Known(roles) });
        return Task.CompletedTask;
    }

    public Task SetEnabled(string id, bool enabled)
    {
        lock (gate) Replace(id, a => a with { Enabled = enabled });
        return Task.CompletedTask;
    }

    private void Replace(string id, Func<StaffAccount, StaffAccount> change)
    {
        var i = accounts.FindIndex(a => a.Id == id);
        if (i >= 0) accounts[i] = change(accounts[i]);
    }
}

/// <summary>Keycloak's admin REST API with the pi-staff-admin client (client credentials), as the monolith's adapter.</summary>
public sealed class KeycloakStaffDirectory(HttpClient http, string baseUrl, string realm, string clientId, string clientSecret) : IStaffDirectory
{
    private static readonly string[] InviteActions = ["UPDATE_PASSWORD", "CONFIGURE_TOTP"];
    private const int InviteLifespanSeconds = 7 * 24 * 3600;
    private string? token;
    private DateTimeOffset tokenUntil;

    private sealed record KcUser(string Id, string Username, string? Email, string? FirstName, string? LastName, bool Enabled, string[]? RequiredActions, long? CreatedTimestamp);
    private sealed record KcRole(string Id, string Name);
    private sealed record KcId(string Id);
    private sealed record TokenResponse([property: JsonPropertyName("access_token")] string AccessToken, [property: JsonPropertyName("expires_in")] int ExpiresIn);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private async Task<string> AccessToken()
    {
        if (token is not null && DateTimeOffset.UtcNow < tokenUntil) return token;
        using var res = await http.PostAsync($"{baseUrl}/realms/{Uri.EscapeDataString(realm)}/protocol/openid-connect/token",
            new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "client_credentials", ["client_id"] = clientId, ["client_secret"] = clientSecret }));
        if (!res.IsSuccessStatusCode) throw new StaffDirectoryException($"Keycloak refused the staff-admin client ({(int)res.StatusCode}). Check STAFF_ADMIN_CLIENT_SECRET.");
        var body = await res.Content.ReadFromJsonAsync<TokenResponse>(Json) ?? throw new StaffDirectoryException("Keycloak sent no token.");
        token = body.AccessToken;
        tokenUntil = DateTimeOffset.UtcNow.AddSeconds(Math.Max(10, body.ExpiresIn - 30));
        return token;
    }

    private async Task<HttpResponseMessage> Call(HttpMethod method, string path, object? body = null)
    {
        var request = new HttpRequestMessage(method, $"{baseUrl}/admin/realms/{Uri.EscapeDataString(realm)}{path}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await AccessToken());
        if (body is not null) request.Content = JsonContent.Create(body, options: Json);
        var res = await http.SendAsync(request);
        if (res.StatusCode == HttpStatusCode.Conflict) throw new StaffDirectoryException("This email already has a staff account.");
        if (!res.IsSuccessStatusCode) throw new StaffDirectoryException($"Keycloak answered {(int)res.StatusCode} to {method} {path.Split('?')[0]}.");
        return res;
    }

    private async Task<T> Get<T>(string path)
    {
        using var res = await Call(HttpMethod.Get, path);
        return await res.Content.ReadFromJsonAsync<T>(Json) ?? throw new StaffDirectoryException("Keycloak sent an empty answer.");
    }

    private async Task<KcRole[]> RealmRoles() => (await Get<KcRole[]>("/roles?briefRepresentation=true")).Where(r => StaffRules.StaffRoles.Contains(r.Name)).ToArray();

    public async Task<IReadOnlyList<StaffAccount>> List()
    {
        var users = await Get<KcUser[]>("/users?max=1000&briefRepresentation=false");
        // One call per role instead of one per user.
        var holders = new Dictionary<string, List<string>>();
        foreach (var role in StaffRules.StaffRoles)
        {
            foreach (var member in await Get<KcId[]>($"/roles/{Uri.EscapeDataString(role)}/users?max=1000&briefRepresentation=true"))
            {
                if (!holders.TryGetValue(member.Id, out var list)) holders[member.Id] = list = new List<string>();
                list.Add(role);
            }
        }
        return users.Where(u => !u.Username.StartsWith("service-account-", StringComparison.Ordinal))
            .Select(u => new StaffAccount(u.Id, u.Email ?? u.Username, u.FirstName ?? "", u.LastName ?? "",
                StaffRules.Known(holders.TryGetValue(u.Id, out var r) ? r : new List<string>()), u.Enabled,
                (u.RequiredActions ?? Array.Empty<string>()).Any(a => InviteActions.Contains(a)),
                u.CreatedTimestamp is { } ms ? Audit.Format(DateTimeOffset.FromUnixTimeMilliseconds(ms)) : null))
            .OrderBy(a => a.Email, StringComparer.Ordinal).ToList();
    }

    public async Task<(StaffAccount Account, bool EmailSent)> Invite(StaffInvite invite)
    {
        var email = invite.Email.Trim().ToLowerInvariant();
        using var created = await Call(HttpMethod.Post, "/users", new
        {
            username = email, email, firstName = invite.FirstName.Trim(), lastName = invite.LastName.Trim(), enabled = true, emailVerified = true, requiredActions = InviteActions,
        });
        var id = created.Headers.Location?.ToString().Split('/').Last() ?? throw new StaffDirectoryException("Keycloak did not return the new account's id.");
        var roles = StaffRules.Known(invite.Roles);
        if (roles.Length > 0) (await Call(HttpMethod.Post, $"/users/{Uri.EscapeDataString(id)}/role-mappings/realm", (await RealmRoles()).Where(r => roles.Contains(r.Name)).ToArray())).Dispose();
        var emailSent = await ResendInvite(id);
        return (new StaffAccount(id, email, invite.FirstName.Trim(), invite.LastName.Trim(), roles, true, true, Audit.Format(DateTimeOffset.UtcNow)), emailSent);
    }

    public async Task<bool> ResendInvite(string id)
    {
        try
        {
            (await Call(HttpMethod.Put, $"/users/{Uri.EscapeDataString(id)}/execute-actions-email?lifespan={InviteLifespanSeconds}", InviteActions)).Dispose();
            return true;
        }
        catch (StaffDirectoryException)
        {
            // Usually no mail server in the realm yet: the admin shares the sign-in link another way.
            return false;
        }
    }

    public async Task SetRoles(string id, string[] roles)
    {
        var current = await Get<KcRole[]>($"/users/{Uri.EscapeDataString(id)}/role-mappings/realm");
        var known = await RealmRoles();
        var remove = current.Where(r => StaffRules.StaffRoles.Contains(r.Name) && !roles.Contains(r.Name)).ToArray();
        var add = known.Where(r => roles.Contains(r.Name) && current.All(c => c.Name != r.Name)).ToArray();
        if (add.Length > 0) (await Call(HttpMethod.Post, $"/users/{Uri.EscapeDataString(id)}/role-mappings/realm", add)).Dispose();
        if (remove.Length > 0) (await Call(HttpMethod.Delete, $"/users/{Uri.EscapeDataString(id)}/role-mappings/realm", remove)).Dispose();
    }

    public async Task SetEnabled(string id, bool enabled)
    {
        (await Call(HttpMethod.Put, $"/users/{Uri.EscapeDataString(id)}", new { enabled })).Dispose();
        // Disabling also ends the person's open sessions, so access stops now, not at the next token refresh.
        if (!enabled) (await Call(HttpMethod.Post, $"/users/{Uri.EscapeDataString(id)}/logout")).Dispose();
    }
}

/// <summary>Request bodies (the monolith's zod schemas); missing fields are refused with a 400.</summary>
public sealed record StaffInviteBody(string? Email, string? FirstName, string? LastName, string[]? Roles);
public sealed record StaffRolesBody(string[]? Roles);
public sealed record StaffEnabledBody(bool? Enabled);
