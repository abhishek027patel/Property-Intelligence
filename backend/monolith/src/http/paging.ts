import type { Request, Response } from "express";
import { MAX_PAGE, pageLimit, type PageOptions, type Stored } from "../platform/store.ts";

/**
 * Keyset paging for staff lists: ?limit=1..1000&cursor=<last id of the previous page>.
 * The response stays an array; when more rows may follow, the "x-next-cursor" header carries the cursor.
 */
export function pageParams(req: Request): PageOptions {
  const limit = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : MAX_PAGE;
  const cursor = typeof req.query.cursor === "string" && /^[A-Za-z0-9_.:-]{1,100}$/.test(req.query.cursor) ? req.query.cursor : null;
  return { limit: pageLimit(limit), after: cursor };
}

export function setNextCursor(res: Response, rows: Stored<unknown>[], options: PageOptions): void {
  const limit = pageLimit(options.limit);
  const last = rows.at(-1);
  if (rows.length === limit && last) res.setHeader("x-next-cursor", last.id);
}
