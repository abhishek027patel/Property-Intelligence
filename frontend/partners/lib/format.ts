import type { QuoteRequestStatus, QuoteStatus, ProjectStatus } from "@pi/domain/vendors";

export { formatDate, formatDateTime } from "@pi/domain/format";

/** Whole rupees in the Indian grouping: ₹1,24,000. */
export const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

type Tone = "good" | "wait" | "bad" | "info" | "plain";

export const requestStatusLabel: Record<QuoteRequestStatus, [string, Tone]> = {
  OPEN: ["Open for quotes", "info"],
  ACCEPTED: ["Customer chose a quote", "plain"],
  CLOSED: ["Closed", "plain"],
  EXPIRED: ["Expired", "plain"],
};

export const quoteStatusLabel: Record<QuoteStatus, [string, Tone]> = {
  SUBMITTED: ["Sent", "info"],
  WITHDRAWN: ["Replaced or withdrawn", "plain"],
  ACCEPTED: ["Accepted", "good"],
  DECLINED: ["Not chosen", "plain"],
  EXPIRED: ["Expired", "plain"],
};

export const projectStatusLabel: Record<ProjectStatus, [string, Tone]> = {
  AGREED: ["Agreed: set milestones", "wait"],
  IN_PROGRESS: ["In progress", "info"],
  COMPLETED: ["Awaiting the customer's confirmation", "wait"],
  COMPLETION_CONFIRMED: ["Completed and confirmed", "good"],
  DISPUTED: ["Disputed: staff are reviewing", "bad"],
  CANCELLED: ["Cancelled", "plain"],
};
