import { VENDOR_STATE_LABELS, type VendorStates } from "@pi/domain/vendors";
import { formatDate } from "@/lib/format";

/** The five states of SSOT A.22, each on its own, never added up into one score. */
export default function States({ states }: { states: VendorStates }) {
  const { verified, licensed, platformApproved: approved, historicallyVerified: history } = states;
  return (
    <div className="pp-states">
      <div className="pp-state">
        <h3>{VENDOR_STATE_LABELS.registered}</h3>
        <p>Since {formatDate(states.registered.since)}.</p>
      </div>
      <div className="pp-state">
        <h3>{VENDOR_STATE_LABELS.verified}</h3>
        <p>{verified.yes && verified.check ? `Business checked on ${formatDate(verified.check.at)}.` : "Not yet. Upload your GST certificate or trade licence; our team checks it."}</p>
      </div>
      <div className="pp-state">
        <h3>{VENDOR_STATE_LABELS.licensed}</h3>
        <p>
          {licensed.categories.length ? `Licence checked for ${licensed.categories.join(", ")}.` : "No licence checked."}
          {licensed.expired.length ? ` Expired: ${licensed.expired.join(", ")}.` : ""}
        </p>
      </div>
      <div className="pp-state">
        <h3>{VENDOR_STATE_LABELS.platformApproved}</h3>
        <p>{approved.suspended ? "Suspended. Our team will contact you." : approved.yes && approved.check ? `Approved on ${formatDate(approved.check.at)}. You receive quote requests.` : "Not yet. You receive quote requests once approved."}</p>
      </div>
      <div className="pp-state">
        <h3>{VENDOR_STATE_LABELS.historicallyVerified}</h3>
        <p>{history.yes ? `${history.confirmedCompletions} completed jobs confirmed by customers.` : `${history.confirmedCompletions} of ${history.needed} completed jobs confirmed by customers.`}</p>
      </div>
    </div>
  );
}
