import type { Request, Response } from "express";
import { pageLimit, type PageOptions, type Stored } from "../platform/store.ts";

/** Rows per page when the caller does not say (a 1,000-row page of jobs is about 1 MB of JSON). */
export const DEFAULT_PAGE = 100;

/**
 * Keyset paging for staff lists: ?limit=1..1000 (default 100)&cursor=<last id of the previous page>.
 * The response stays an array; when more rows may follow, the "x-next-cursor" header carries the cursor.
 */
export function pageParams(req: Request): PageOptions {
  const limit = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : DEFAULT_PAGE;
  const cursor = typeof req.query.cursor === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(req.query.cursor) ? req.query.cursor : null;
  return { limit: pageLimit(limit), after: cursor };
}

export function setNextCursor(res: Response, rows: Stored<unknown>[], options: PageOptions): void {
  const limit = pageLimit(options.limit);
  const last = rows.at(-1);
  if (rows.length === limit && last) res.setHeader("x-next-cursor", last.id);
}
