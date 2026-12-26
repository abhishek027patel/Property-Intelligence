"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import type { ChecklistItem, InspectionDraft, InspectionJob, ItemResult, RoomDimension } from "@pi/domain/inspection";
import { emptyResult } from "@pi/domain/inspection";
import type { AssessmentCoverage, Severity } from "@pi/domain/trust";
import { coverageLabel } from "@pi/domain/trust";
import { loadDraft, makeThumbnail, saveDraft, type SaveResult } from "@/lib/inspection/draft-store";
import { checkSubmission, itemProblems, problemText, roomProblems } from "@pi/domain/inspection-rules";
import { formatDateTime } from "@pi/domain/format";
import { isUntouched, keepLocalCopy } from "@pi/domain/inspection-sync";
import { usingApi } from "@/lib/api/client";
import { putPhoto } from "@/lib/inspection/photo-store";
import { fetchServerDraft, submitInspection, syncDraft, waitingPhotos, reopenIfReturned, takeServerCopy } from "@/lib/inspection/sync";

type View = { name: "overview" } | { name: "checklist" } | { name: "item"; itemId: string } | { name: "rooms" } | { name: "review" };

const coverageOptions: AssessmentCoverage[] = ["ASSESSED", "LIMITED", "NOT_ACCESSIBLE", "NOT_ASSESSED"];
const severityOptions: Severity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const severityText: Record<Severity, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" };
const MAX_PHOTOS_PER_ITEM = 8;

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

type SyncState =
  | { kind: "idle" }
  | { kind: "syncing" }
  | { kind: "synced"; at: string; waiting: number }
  | { kind: "offline" | "error"; message: string }
  | { kind: "conflict"; message: string };

/** Copies evidence ids from a synced snapshot onto the current draft (the user may have kept editing). */
function withEvidenceIds(current: InspectionDraft, synced: InspectionDraft): InspectionDraft {
  const ids = new Map<string, string>();
  for (const r of Object.values(synced.results)) for (const p of r.photos) if (p.evidenceId) ids.set(p.id, p.evidenceId);
  if (ids.size === 0) return current;
  const results = Object.fromEntries(
    Object.entries(current.results).map(([k, r]) => [k, { ...r, photos: r.photos.map((p) => (ids.has(p.id) && !p.evidenceId ? { ...p, evidenceId: ids.get(p.id) } : p)) }]),
  );
  return { ...current, results, unsent: synced.unsent };
}

/**
 * Inspector field workflow (SSOT Phase 18). Everything is saved on the device after each change.
 * With the API connected, photos (full size) and the draft also sync to the server in the background.
 */
export default function InspectionApp({ job, checklist }: { job: InspectionJob; checklist: ChecklistItem[] }) {
  const [draft, setDraft] = useState<InspectionDraft | null>(null);
  const [view, setView] = useState<View>({ name: "overview" });
  const [saveState, setSaveState] = useState<SaveResult>({ ok: true });
  const online = useOnline();
  const topRef = useRef<HTMLDivElement>(null);
  const [sync, setSync] = useState<SyncState>({ kind: "idle" });
  const [submitError, setSubmitError] = useState<{ message: string; problems: string[] } | null>(null);
  const syncing = useRef(false);
  const again = useRef(false);
  const draftRef = useRef<InspectionDraft | null>(null);
  useEffect(() => { draftRef.current = draft; }, [draft]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft is on this device: read after the server's HTML is taken over
    setDraft(loadDraft(job.id));
  }, [job.id]);

  const update = useCallback((change: (current: InspectionDraft) => InspectionDraft) => {
    setDraft((current) => {
      if (!current) return current;
      const next = { ...change(current), updatedAt: new Date().toISOString() };
      setSaveState(saveDraft(next));
      return next;
    });
  }, []);

  /** What syncing learns (which copy the server has): kept with the draft, but not an edit. */
  const remember = useCallback((change: (current: InspectionDraft) => InspectionDraft) => {
    if (draftRef.current) draftRef.current = change(draftRef.current);
    setDraft((current) => {
      if (!current) return current;
      const next = change(current);
      saveDraft(next);
      return next;
    });
  }, []);

  /** Before any work on this device: another one may have begun. The server's copy is where this one starts. */
  const untouched = draft !== null && isUntouched(draft);
  useEffect(() => {
    if (!usingApi || !untouched || !online) return;
    fetchServerDraft(job.id).then((server) => {
      if (server) remember((d) => (isUntouched(d) ? server : d));
    }, () => undefined); // if this fails, the server refuses to replace what it has
  }, [job.id, untouched, online, remember]);

  /** QA can send a submitted inspection back: ask the server when this page opens, comes back to the front, or reconnects. */
  const submittedAt = draft?.submittedAt ?? null;
  useEffect(() => {
    if (!usingApi || !submittedAt) return;
    let live = true;
    const check = () => {
      if (document.visibilityState === "hidden" || !navigator.onLine) return;
      fetchServerDraft(job.id).then((server) => {
        const current = draftRef.current;
        if (!live || !current) return;
        const next = reopenIfReturned(current, server);
        if (next === current) return;
        saveDraft(next);
        setDraft(next);
      }, () => undefined); // offline or signed out: it stays locked until the next check
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, [job.id, submittedAt, online]);

  /** Background sync: one at a time; if the draft changed meanwhile, run again. */
  const runSync = useCallback(async () => {
    if (!usingApi) return;
    if (syncing.current) {
      again.current = true;
      return;
    }
    syncing.current = true;
    do {
      again.current = false;
      const current = draftRef.current;
      if (!current || current.submittedAt) break;
      setSync({ kind: "syncing" });
      const result = await syncDraft(current, remember);
      // The next round must already know which photos are up.
      if (draftRef.current) draftRef.current = withEvidenceIds(draftRef.current, result.draft);
      setDraft((d) => {
        if (!d) return d;
        const merged = withEvidenceIds(d, result.draft);
        if (merged !== d) saveDraft(merged);
        return merged;
      });
      if (result.ok) setSync({ kind: "synced", at: new Date().toISOString(), waiting: result.waiting });
      else setSync(result.kind === "conflict" ? { kind: "conflict", message: result.message } : { kind: result.kind, message: result.message });
    } while (again.current);
    syncing.current = false;
  }, [remember]);

  // Sync 1.5 s after the last change, and when the connection comes back.
  const updatedAt = draft?.updatedAt;
  useEffect(() => {
    if (!usingApi || !updatedAt || sync.kind === "conflict") return;
    const t = setTimeout(() => void runSync(), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on edits and reconnects only
  }, [updatedAt, online, runSync]);

  const keepMine = async () => {
    try {
      const server = await fetchServerDraft(job.id);
      update((d) => keepLocalCopy(d, server, new Date().toISOString()));
      setSync({ kind: "idle" });
    } catch {
      setSync({ kind: "error", message: "Could not reach the server. Try again." });
    }
  };
  const applyServerCopy = async () => {
    const server = await fetchServerDraft(job.id).catch(() => null);
    if (!server) {
      setSync({ kind: "error", message: "Could not load the server's version. Try again." });
      return;
    }
    // Photos still waiting on this device are kept: the server cannot have them yet.
    const merged = takeServerCopy(draftRef.current ?? server, server);
    setDraft(merged);
    saveDraft(merged);
    setSync({ kind: "synced", at: new Date().toISOString(), waiting: 0 });
  };

  const checkIn = () => {
    update((d) => ({ ...d, checkedInAt: new Date().toISOString() }));
  };

  const submit = async () => {
    setSubmitError(null);
    if (!usingApi) {
      update((d) => ({ ...d, submittedAt: new Date().toISOString() }));
      return;
    }
    setSync({ kind: "syncing" });
    const result = await submitInspection(draftRef.current ?? draft!, remember);
    setDraft(result.draft);
    saveDraft(result.draft);
    if (result.ok) setSync({ kind: "synced", at: new Date().toISOString(), waiting: 0 });
    else {
      setSync({ kind: "error", message: result.message });
      setSubmitError({ message: result.message, problems: result.problems });
    }
  };

  const go = (next: View) => {
    setView(next);
    topRef.current?.scrollIntoView({ block: "start" });
  };

  const check = useMemo(() => (draft ? checkSubmission(draft, checklist) : null), [draft, checklist]);

  if (!draft || !check) {
    return (
      <div className="insp-shell">
        <p className="insp-loading">Loading inspection saved on this device…</p>
      </div>
    );
  }

  const locked = draft.submittedAt !== null;

  return (
    <div className="insp-shell" ref={topRef}>
      <header className="insp-bar">
        {view.name === "overview" ? (
          <Link href="/inspector" className="insp-back">
            ← Jobs
          </Link>
        ) : (
          <button type="button" className="insp-back" onClick={() => go(view.name === "item" ? { name: "checklist" } : { name: "overview" })}>
            ← {view.name === "item" ? "Checklist" : "Job"}
          </button>
        )}
        <strong>{job.id}</strong>
        <span className={`insp-net ${online ? "is-online" : "is-offline"}`} role="status">
          {online ? "Online" : "Offline"}
        </span>
      </header>

      {!saveState.ok && (
        <p className="insp-banner insp-banner--bad" role="alert">
          {saveState.reason === "QUOTA"
            ? "Device storage is full. Your last change was not saved. Remove some photos or free up space."
            : "This browser is blocking local storage, so changes are not being saved."}
        </p>
      )}
      {!online && saveState.ok && (
        <p className="insp-banner" role="status">
          You are offline. Keep working — everything is saved on this device{usingApi ? " and will sync when you reconnect" : ""}.
        </p>
      )}
      {usingApi && online && !locked && <SyncBanner state={sync} waiting={waitingPhotos(draft)} onRetry={() => void runSync()} onKeepMine={() => void keepMine()} onUseServer={() => void applyServerCopy()} />}

      {!locked && draft.returned && (
        <section className="insp-banner insp-banner--warn" aria-labelledby="insp-returned-title">
          <h2 id="insp-returned-title">QA sent this back</h2>
          <p>{draft.returned.reason}</p>
          {draft.returned.changes.length > 0 && (
            <ul>
              {draft.returned.changes.map((c) => <li key={c.title}>{c.title}: {c.note}</li>)}
            </ul>
          )}
          <p>Correct it here, then submit again.</p>
        </section>
      )}

      {view.name === "overview" && (
        <Overview
          job={job}
          draft={draft}
          completeCount={check.completeCount}
          totalCount={check.totalCount}
          locked={locked}
          onCheckIn={checkIn}
          onStart={() => go({ name: "checklist" })}
          onRooms={() => go({ name: "rooms" })}
          onReview={() => go({ name: "review" })}
        />
      )}

      {view.name === "checklist" && (
        <Checklist checklist={checklist} draft={draft} completeCount={check.completeCount} onOpen={(itemId) => go({ name: "item", itemId })} onReview={() => go({ name: "review" })} />
      )}

      {view.name === "item" && (
        <ItemEditor
          key={view.itemId}
          checklist={checklist}
          itemId={view.itemId}
          result={draft.results[view.itemId] ?? emptyResult()}
          locked={locked}
          jobId={job.id}
          onChange={(result) => update((d) => ({ ...d, results: { ...d.results, [view.itemId]: result } }))}
          onNavigate={(itemId) => go(itemId ? { name: "item", itemId } : { name: "checklist" })}
        />
      )}

      {view.name === "rooms" && (
        <Rooms rooms={draft.rooms} locked={locked} onChange={(rooms) => update((d) => ({ ...d, rooms }))} onDone={() => go({ name: "overview" })} />
      )}

      {view.name === "review" && (
        <Review
          check={check}
          draft={draft}
          onOpenItem={(itemId) => go({ name: "item", itemId })}
          onRooms={() => go({ name: "rooms" })}
          onCheckIn={() => go({ name: "overview" })}
          submitting={sync.kind === "syncing"}
          submitError={submitError}
          onSubmit={() => void submit()}
        />
      )}
    </div>
  );
}

export function Overview(props: {
  job: InspectionJob;
  draft: InspectionDraft;
  completeCount: number;
  totalCount: number;
  locked: boolean;
  onCheckIn: () => void;
  onStart: () => void;
  onRooms: () => void;
  onReview: () => void;
}) {
  const { job, draft } = props;
  return (
    <main className="insp-page">
      <p className="insp-kicker">INSPECTION · {formatDateTime(job.scheduledAt)}</p>
      <h1>{job.propertyTitle}</h1>
      <p className="insp-address">{job.address}</p>
      <dl className="insp-facts">
        <div>
          <dt>Property ID</dt>
          <dd>{job.propertyId}</dd>
        </div>
        <div>
          <dt>Access</dt>
          <dd>{job.accessContact}</dd>
        </div>
        <div>
          <dt>Customer notes</dt>
          <dd>{job.customerNotes}</dd>
        </div>
      </dl>

      {draft.submittedAt ? (
        <section className="insp-card insp-card--done">
          <h2>Submitted {formatDateTime(draft.submittedAt)}</h2>
          <p>
            {usingApi ? "QA has it now. If they send it back, it opens here again." : "Saved on this device (sample mode, no server connected)."}
          </p>
        </section>
      ) : draft.checkedInAt ? (
        <p className="insp-ok">Checked in {formatDateTime(draft.checkedInAt)}</p>
      ) : (
        <button type="button" className="insp-primary" onClick={props.onCheckIn}>
          Check in on arrival
        </button>
      )}

      <div className="insp-actions">
        <button type="button" className="insp-secondary" onClick={props.onStart}>
          <span>Checklist</span>
          <small>
            {props.completeCount} of {props.totalCount} complete
          </small>
        </button>
        <button type="button" className="insp-secondary" onClick={props.onRooms}>
          <span>Room dimensions</span>
          <small>{draft.rooms.length} rooms</small>
        </button>
        <button type="button" className="insp-secondary" onClick={props.onReview}>
          <span>{props.locked ? "Submitted summary" : "Review and submit"}</span>
          <small>Check what is missing</small>
        </button>
      </div>
    </main>
  );
}

function itemStatus(result: ItemResult | undefined): { label: string; tone: "none" | "ok" | "warn" | "issue" } {
  if (!result || result.coverage === null) return { label: "Not started", tone: "none" };
  if (itemProblems(result).length) return { label: "Needs info", tone: "warn" };
  if (result.severity) return { label: `Finding · ${severityText[result.severity]}`, tone: "issue" };
  return { label: coverageLabel[result.coverage], tone: "ok" };
}

export function Checklist(props: {
  checklist: ChecklistItem[];
  draft: InspectionDraft;
  completeCount: number;
  onOpen: (itemId: string) => void;
  onReview: () => void;
}) {
  const categories = [...new Set(props.checklist.map((i) => i.category))];
  const pct = Math.round((props.completeCount / Math.max(props.checklist.length, 1)) * 100);
  return (
    <main className="insp-page">
      <h1>Checklist</h1>
      <div className="insp-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Checklist complete">
        <i style={{ width: `${pct}%` }} />
      </div>
      <p className="insp-muted">
        {props.completeCount} of {props.checklist.length} items complete
      </p>
      {categories.map((category) => (
        <section key={category} className="insp-group">
          <h2>{category}</h2>
          <ul>
            {props.checklist
              .filter((i) => i.category === category)
              .map((item) => {
                const status = itemStatus(props.draft.results[item.id]);
                const photos = props.draft.results[item.id]?.photos.length ?? 0;
                return (
                  <li key={item.id}>
                    <button type="button" onClick={() => props.onOpen(item.id)}>
                      <span>
                        <strong>{item.label}</strong>
                        <small>
                          {item.id}
                          {photos ? ` · ${photos} photo${photos > 1 ? "s" : ""}` : ""}
                        </small>
                      </span>
                      <em className={`insp-chip insp-chip--${status.tone}`}>{status.label}</em>
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      <button type="button" className="insp-primary" onClick={props.onReview}>
        Review and submit
      </button>
    </main>
  );
}

export function ItemEditor(props: {
  jobId: string;
  checklist: ChecklistItem[];
  itemId: string;
  result: ItemResult;
  locked: boolean;
  onChange: (result: ItemResult) => void;
  onNavigate: (itemId: string | null) => void;
}) {
  const index = props.checklist.findIndex((i) => i.id === props.itemId);
  const item = props.checklist[index];
  const [photoError, setPhotoError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!item) return <p className="insp-page">Checklist item not found.</p>;
  const r = props.result;
  const set = (patch: Partial<ItemResult>) => props.onChange({ ...r, ...patch });
  const problems = itemProblems(r);
  const prev = props.checklist[index - 1];
  const next = props.checklist[index + 1];

  const addPhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []).filter((f) => f.type.startsWith("image/"));
    event.target.value = "";
    if (!files.length) return;
    const room = MAX_PHOTOS_PER_ITEM - r.photos.length;
    if (room <= 0) {
      setPhotoError(`Up to ${MAX_PHOTOS_PER_ITEM} photos per item.`);
      return;
    }
    setBusy(true);
    setPhotoError("");
    try {
      const added = [];
      for (const file of files.slice(0, room)) {
        const id = newId("PH");
        // Full-size file waits in IndexedDB until uploaded; the draft keeps only a small preview.
        if (usingApi) await putPhoto(id, { blob: file, jobId: props.jobId, itemId: props.itemId, name: file.name });
        added.push({ id, name: file.name, thumbnail: await makeThumbnail(file), capturedAt: new Date().toISOString(), evidenceId: null });
      }
      set({ photos: [...r.photos, ...added] });
      if (files.length > room) setPhotoError(`Only ${room} photo(s) added — limit is ${MAX_PHOTOS_PER_ITEM} per item.`);
    } catch {
      setPhotoError("Could not read that photo. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="insp-page">
      <p className="insp-kicker">
        {item.category.toUpperCase()} · {index + 1} OF {props.checklist.length}
      </p>
      <h1>{item.label}</h1>
      <p className="insp-guidance">{item.guidance}</p>

      <fieldset className="insp-field" disabled={props.locked}>
        <legend>Assessment</legend>
        <div className="insp-segment">
          {coverageOptions.map((option) => (
            <button type="button" key={option} aria-pressed={r.coverage === option} className={r.coverage === option ? "is-on" : ""} onClick={() => set({ coverage: option })}>
              {coverageLabel[option]}
            </button>
          ))}
        </div>
        {r.coverage && r.coverage !== "ASSESSED" && (
          <label className="insp-text">
            <span>Why was this not fully assessed?</span>
            <textarea value={r.coverageReason} onChange={(e) => set({ coverageReason: e.target.value })} placeholder="For example: room locked, furniture blocking, no safe access" rows={2} />
          </label>
        )}
      </fieldset>

      {r.coverage && r.coverage !== "NOT_ASSESSED" && r.coverage !== "NOT_ACCESSIBLE" && (
        <fieldset className="insp-field" disabled={props.locked}>
          <legend>Issue found?</legend>
          <div className="insp-segment">
            <button type="button" aria-pressed={r.severity === null} className={r.severity === null ? "is-on" : ""} onClick={() => set({ severity: null })}>
              No issue
            </button>
            {severityOptions.map((s) => (
              <button type="button" key={s} aria-pressed={r.severity === s} className={r.severity === s ? `is-on sev-${s.toLowerCase()}` : ""} onClick={() => set({ severity: s })}>
                {severityText[s]}
              </button>
            ))}
          </div>
          {r.severity && (
            <label className="insp-text">
              <span>What did you observe?</span>
              <textarea value={r.observation} onChange={(e) => set({ observation: e.target.value })} placeholder="Describe what you saw, where, and how large. Observation only — not the cause." rows={3} />
            </label>
          )}
        </fieldset>
      )}

      {item.measurement && r.coverage && r.coverage !== "NOT_ASSESSED" && r.coverage !== "NOT_ACCESSIBLE" && (
        <label className="insp-text insp-field">
          <span>
            {item.measurement.label} ({item.measurement.unit}) — optional
          </span>
          <input inputMode="decimal" value={r.measurement} disabled={props.locked} onChange={(e) => set({ measurement: e.target.value })} placeholder={`Reading in ${item.measurement.unit}`} />
        </label>
      )}

      <section className="insp-field">
        <h2 className="insp-legend">Photos</h2>
        {r.photos.length > 0 && (
          <ul className="insp-photos">
            {r.photos.map((photo) => (
              <li key={photo.id}>
                {photo.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element -- data URL thumbnail stored on device
                  <img src={photo.thumbnail} alt={`${item.label} — ${photo.name}`} />
                ) : (
                  <span className="insp-photo-stub">Stored on server</span>
                )}
                {usingApi && <small className={`insp-photo-state${photo.evidenceId ? " is-up" : ""}`}>{photo.evidenceId ? "Uploaded" : "Waiting"}</small>}
                {!props.locked && (
                  <button type="button" aria-label={`Remove ${photo.name}`} onClick={() => set({ photos: r.photos.filter((p) => p.id !== photo.id) })}>
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!props.locked && (
          <label className="insp-capture">
            <input type="file" accept="image/*" capture="environment" multiple onChange={addPhotos} disabled={busy} />
            <span>{busy ? "Saving photo…" : "Take or add photos"}</span>
          </label>
        )}
        {photoError && <p className="insp-error">{photoError}</p>}
        <p className="insp-muted">
          {usingApi
            ? "Full-size photos upload in the background and are checked by the server (SHA-256). Until then they stay on this device."
            : "Photos are kept on this device as small previews (sample mode — no server connected)."}
        </p>
        {r.severity && r.photos.length === 0 && (
          <label className="insp-text">
            <span>No photo? Say why</span>
            <input value={r.noEvidenceReason} disabled={props.locked} onChange={(e) => set({ noEvidenceReason: e.target.value })} placeholder="For example: camera not permitted by occupant" />
          </label>
        )}
      </section>

      {problems.length > 0 && !props.locked && (
        <ul className="insp-problems" aria-label="Still needed">
          {problems.map((p) => (
            <li key={p}>{problemText[p]}</li>
          ))}
        </ul>
      )}

      <nav className="insp-nav" aria-label="Checklist navigation">
        <button type="button" className="insp-secondary" disabled={!prev} onClick={() => prev && props.onNavigate(prev.id)}>
          ← Previous
        </button>
        <button type="button" className="insp-primary" onClick={() => props.onNavigate(next ? next.id : null)}>
          {next ? "Next item →" : "Back to checklist"}
        </button>
      </nav>
    </main>
  );
}

export function Rooms(props: { rooms: RoomDimension[]; locked: boolean; onChange: (rooms: RoomDimension[]) => void; onDone: () => void }) {
  const patch = (id: string, change: Partial<RoomDimension>) => props.onChange(props.rooms.map((r) => (r.id === id ? { ...r, ...change } : r)));
  return (
    <main className="insp-page">
      <h1>Room dimensions</h1>
      <p className="insp-guidance">Measured values feed the report and, later, the AI Designer. Leave a field empty if you could not measure it.</p>
      {props.rooms.length === 0 && <p className="insp-muted">No rooms yet.</p>}
      {props.rooms.map((room) => {
        const problems = roomProblems(room);
        return (
          <fieldset key={room.id} className="insp-room" disabled={props.locked}>
            <legend className="sr-only">{room.room || "Room"}</legend>
            <label className="insp-text">
              <span>Room</span>
              <input value={room.room} onChange={(e) => patch(room.id, { room: e.target.value })} placeholder="For example: Primary bedroom" />
            </label>
            <div className="insp-dims">
              {(["lengthM", "widthM", "heightM"] as const).map((field) => (
                <label key={field} className="insp-text">
                  <span>{field === "lengthM" ? "Length" : field === "widthM" ? "Width" : "Height"} (m)</span>
                  <input inputMode="decimal" value={room[field]} onChange={(e) => patch(room.id, { [field]: e.target.value })} />
                </label>
              ))}
            </div>
            {problems.length > 0 && <p className="insp-error">{problems.join(". ")}</p>}
            {!props.locked && (
              <button type="button" className="insp-link" onClick={() => props.onChange(props.rooms.filter((r) => r.id !== room.id))}>
                Remove room
              </button>
            )}
          </fieldset>
        );
      })}
      {!props.locked && (
        <button type="button" className="insp-secondary" onClick={() => props.onChange([...props.rooms, { id: newId("RM"), room: "", lengthM: "", widthM: "", heightM: "" }])}>
          + Add room
        </button>
      )}
      <button type="button" className="insp-primary" onClick={props.onDone}>
        Done
      </button>
    </main>
  );
}

export function Review(props: {
  check: ReturnType<typeof checkSubmission>;
  draft: InspectionDraft;
  onOpenItem: (itemId: string) => void;
  onRooms: () => void;
  onCheckIn: () => void;
  submitting?: boolean;
  submitError?: { message: string; problems: string[] } | null;
  onSubmit: () => void;
}) {
  const { check, draft } = props;
  const photoCount = Object.values(draft.results).reduce((n, r) => n + r.photos.length, 0);

  if (draft.submittedAt) {
    return (
      <main className="insp-page">
        <h1>Inspection submitted</h1>
        <section className="insp-card insp-card--done">
          <p>
            {check.totalCount} items · {check.findingCount} findings · {photoCount} photos · {draft.rooms.length} rooms
          </p>
          <p>
            {usingApi
              ? `Sent to operations ${formatDateTime(draft.submittedAt)}. QA will review it against the uploaded evidence.`
              : `Saved on this device ${formatDateTime(draft.submittedAt)} (sample mode — no server connected). Do not clear this browser's data.`}
          </p>
        </section>
        <Link className="insp-secondary" href="/inspector">
          Back to jobs
        </Link>
      </main>
    );
  }

  return (
    <main className="insp-page">
      <h1>Review and submit</h1>
      <dl className="insp-facts insp-facts--grid">
        <div>
          <dt>Complete</dt>
          <dd>
            {check.completeCount} / {check.totalCount}
          </dd>
        </div>
        <div>
          <dt>Findings</dt>
          <dd>{check.findingCount}</dd>
        </div>
        <div>
          <dt>Photos</dt>
          <dd>{photoCount}</dd>
        </div>
        <div>
          <dt>Rooms</dt>
          <dd>{draft.rooms.length}</dd>
        </div>
      </dl>

      {check.notCheckedIn && (
        <button type="button" className="insp-problem-row" onClick={props.onCheckIn}>
          <strong>Not checked in</strong>
          <span>Check in on the job page first</span>
        </button>
      )}
      {check.incomplete.map(({ item, problems }) => (
        <button type="button" key={item.id} className="insp-problem-row" onClick={() => props.onOpenItem(item.id)}>
          <strong>{item.label}</strong>
          <span>{problems.map((p) => problemText[p]).join(" · ")}</span>
        </button>
      ))}
      {check.roomIssues.map(({ room, problems }) => (
        <button type="button" key={room.id} className="insp-problem-row" onClick={props.onRooms}>
          <strong>{room.room || "Unnamed room"}</strong>
          <span>{problems.join(" · ")}</span>
        </button>
      ))}
      {check.ready && <p className="insp-ok">Everything required is recorded.</p>}

      {props.submitError && (
        <div className="insp-banner insp-banner--bad" role="alert">
          <p>{props.submitError.message}</p>
          {props.submitError.problems.length > 0 && (
            <ul>
              {props.submitError.problems.slice(0, 8).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <button type="button" className="insp-primary" disabled={!check.ready || props.submitting} onClick={props.onSubmit}>
        {props.submitting ? "Uploading and submitting…" : "Submit inspection"}
      </button>
      <p className="insp-muted">After submitting, items are locked. Operations QA reviews findings against their evidence.</p>
    </main>
  );
}

function SyncBanner(props: { state: SyncState; waiting: number; onRetry: () => void; onKeepMine: () => void; onUseServer: () => void }) {
  const { state } = props;
  if (state.kind === "conflict") {
    return (
      <div className="insp-banner insp-banner--bad" role="alert">
        <p>The server has a newer version of this inspection (another device saved it). Choose which to keep.</p>
        <div className="insp-banner-actions">
          <button type="button" onClick={props.onUseServer}>Use the server version</button>
          <button type="button" onClick={props.onKeepMine}>Keep this device&apos;s version</button>
        </div>
      </div>
    );
  }
  if (state.kind === "error" || state.kind === "offline") {
    return (
      <div className="insp-banner insp-banner--bad" role="status">
        <p>Not synced: {state.message} Your work is safe on this device.</p>
        <div className="insp-banner-actions">
          <button type="button" onClick={props.onRetry}>Try again</button>
        </div>
      </div>
    );
  }
  const text =
    state.kind === "syncing"
      ? "Syncing…"
      : state.kind === "synced"
        ? `Synced ${formatDateTime(state.at)}${props.waiting ? ` · ${props.waiting} photo(s) waiting` : ""}`
        : props.waiting
          ? `${props.waiting} photo(s) waiting to upload`
          : "Changes sync automatically";
  return (
    <p className="insp-sync" role="status">
      {text}
    </p>
  );
}
