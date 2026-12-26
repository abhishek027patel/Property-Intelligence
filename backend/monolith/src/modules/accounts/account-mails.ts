import type { AccountRules, AccountStep, Audience } from "../../domain/accounts.ts";
import type { Notification } from "../../platform/integrations.ts";

/** Service messages about the account itself: no advertising, and nothing the person can switch off. */
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
const months = (days: number) => (days % 365 === 0 ? `${days / 365} year${days === 365 ? "" : "s"}` : `${days} days`);

/** What is kept, in the words the deletion page uses too. */
export const keptText = (r: AccountRules) =>
  `We then delete your uploaded documents, designs and photos. Your name, contact details and address go into a locked archive for ${months(r.archiveDays)} and are then erased. Bills and payments are kept for ${r.billingYears} financial years, as the law asks. Reports stay with the property, without your name.`;

const vendorKeptText = (r: AccountRules) =>
  `We then delete your profile and the documents you uploaded for checks. Your name, contact details, business name and GSTIN go into a locked archive for ${months(r.archiveDays)} and are then erased. Customers keep the records of work you did for them, with your business name.`;

export function accountMail(step: Extract<AccountStep, { do: "NOTIFY" | "WARN" }>, to: { audience: Audience; name: string; email: string; deactivated: boolean }, rules: AccountRules, appUrl: string): Notification {
  const hello = ["Deleted customer", "Deleted vendor", "Customer"].includes(to.name) ? "Hello," : `Hello ${to.name.split(" ")[0] || "there"},`;
  const vendor = to.audience === "vendor", link = to.audience === "customer" ? `${appUrl}/account` : appUrl, kept = vendor ? vendorKeptText(rules) : keptText(rules);
  const [template, subject, body] = ((): [string, string, string] => {
    if (to.audience === "staff") {
      if (step.do === "WARN") return ["staff-lock-warning", `Your staff account will be locked on ${day(step.on)}`, `You have not signed in for a while. Because staff can see customers' details, unused staff accounts are locked. Yours will be locked on ${day(step.on)}.\n\nTo keep it, sign in before that day: ${link}`];
      return ["staff-locked", "Your staff account is locked", "Nobody has signed in to your staff account for a long time, so it is now locked. If you need it again, ask a platform admin to open it."];
    }
    if (step.do === "WARN" && !to.deactivated) return ["account-deactivation-warning", `Your account will be deactivated on ${day(step.on)}`, `You have not signed in for a while. On ${day(step.on)} your account will be deactivated. Nothing is deleted then, and signing in opens it again.${vendor ? " While it is deactivated you get no new leads." : ""}\n\nTo keep it as it is, sign in before that day: ${link}`];
    if (step.do === "WARN") return ["account-deletion-warning", `Your account will be deleted on ${day(step.on)}`, `Your account is deactivated because nobody has signed in for a long time. It will be deleted on ${day(step.on)}.\n\nTo keep it, sign in before that day: ${link}\n${vendor ? "" : "You can download your reports and your data there too.\n"}\n${kept}`];
    if (step.notice === "DEACTIVATED") return ["account-deactivated", "Your account is deactivated", `Nobody has signed in to your account for a long time, so it is now deactivated. Nothing was deleted.${vendor ? " You get no new leads until you sign in." : ""}\n\nSign in at any time to open it again: ${link}\n\nIf nobody signs in for ${months(rules.deleteAfterDays)}, we will delete the account. We will write to you before that.`];
    if (step.notice === "DELETION_REQUESTED") return ["account-deletion-requested", "We received your request to delete your account", `We received your request to delete your account. Our team carries it out once nothing is in progress for you, and we will write to you when it is done. Until then you can cancel it: ${appUrl}/account/privacy\n\nIf this was not you, sign in, cancel the request and change your password.\n\n${keptText(rules)}`];
    return ["account-deleted", "Your account was deleted", `Your account was deleted. This is the last message about it, and your address is removed from our mailing records with it.\n\n${kept.replace(/^We then delete/, "We deleted")}`];
  })();
  return { channel: "email", to: to.email, template, subject, text: `${hello}\n\n${body}\n\n— Property Intelligence`, whatsappTemplate: "", whatsappParams: [], jobId: "" };
}
