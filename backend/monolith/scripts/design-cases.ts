import type { DesignChangeCase } from "../src/domain/ai-design-change.ts";
import { templateById, type DesignData } from "../src/domain/design.ts";

/** The starting design of a golden case: a platform template, with some items marked as the customer's own. */
export function designCaseData(c: DesignChangeCase): DesignData {
  const data = structuredClone(templateById(c.template)!.data);
  for (const i of data.items) if (c.existing?.includes(i.id)) i.status = "EXISTING";
  return data;
}
