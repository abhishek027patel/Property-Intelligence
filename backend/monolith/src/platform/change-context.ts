import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { newEvent, type DomainEvent } from "./events.ts";

/**
 * Which request is changing something (SSOT 57). The first record a request saves carries an event, in the same
 * transaction, that says who asked for what. Minutes later that event makes sure that the audit log has an entry for the
 * request: if the detailed one was never written (this copy stopped, the platform database was away), a plain one is.
 */
type Change = { auditId: string; actorId: string; request: string; correlationId: string | null; marked: boolean };
const current = new AsyncLocalStorage<Change>();

export const CHANGE_SAVED = "ChangeSaved";
/** Long after any request has ended, so the detailed entry is there first. */
export const CHECK_AUDIT_AFTER_SECONDS = 5 * 60;

export function trackChanges<T>(who: { actorId: string; request: string; correlationId: string | null }, run: (auditId: string) => T): T {
  const change: Change = { ...who, auditId: randomUUID(), marked: false };
  return current.run(change, () => run(change.auditId));
}

/** The event to store with this save, if it is the request's first; undo() when the save fails. */
export function changeMarker(aggregateId: string): { event: DomainEvent; undo: () => void } | null {
  const c = current.getStore();
  if (!c || c.marked) return null;
  c.marked = true;
  const event = { ...newEvent(CHANGE_SAVED, "audit", aggregateId, { actorId: c.actorId, request: c.request }, c.correlationId), eventId: c.auditId };
  return { event, undo: () => { c.marked = false; } };
}
