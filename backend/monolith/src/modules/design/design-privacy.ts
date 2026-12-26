import { shownImage, type DesignImage } from "../../domain/design-images.ts";
import { shownRender, type DesignRender } from "../../domain/design-renders.ts";
import type { Design, DesignVersion } from "../../domain/design.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import { deleteDesignImages } from "./design-images-module.ts";
import { eraseDesigns, exportDesigns } from "./design-module.ts";
import { deleteDesignRenders } from "./design-renders-module.ts";

export type DesignRecords = { designs: AggregateStore<Design>; versions: AggregateStore<DesignVersion>; images: AggregateStore<DesignImage>; renders: AggregateStore<DesignRender>; storage: ObjectStorage };

/** The Design Studio's part of a customer's data export and account deletion (floor plans are security-sensitive, SSOT 137.13). */
export function designPrivacy(deps: DesignRecords) {
  return {
    async export(ownerId: string) {
      return {
        designs: await exportDesigns(deps, ownerId),
        designPhotos: (await findEvery(deps.images, { ownerId, state: "ACTIVE" })).map((i) => ({ designId: i.data.designId, ...shownImage(i.data), agreedAt: i.data.consent.at })),
        designImagesMade: (await findEvery(deps.renders, { ownerId, state: "READY" })).map((r) => ({ designId: r.data.designId, ...shownRender(r.data) })),
      };
    },
    /** What a deletion will erase, for the plan that staff and the customer read; null when there is nothing. */
    async plan(ownerId: string): Promise<{ count: number; line: string } | null> {
      const [count, photos, renders] = await Promise.all([deps.designs.count({ ownerId, state: "ACTIVE" }), deps.images.count({ ownerId, state: "ACTIVE" }), deps.renders.count({ ownerId, state: "READY" })]);
      if (!count) return null;
      const kept = ["every saved version", ...(photos ? [`${photos} photo${photos === 1 ? "" : "s"}`] : []), ...(renders ? [`${renders} conceptual image${renders === 1 ? "" : "s"}`] : [])];
      return { count, line: `${count} design${count === 1 ? "" : "s"} in the Design Studio, with ${kept.length > 1 ? `${kept.slice(0, -1).join(", ")} and ${kept.at(-1)}` : kept[0]}.` };
    },
    /** Files first, then what is known about them. Safe to run again. */
    async erase(ownerId: string, pseudonym: string): Promise<void> {
      await deleteDesignRenders(deps, { ownerId }, pseudonym);
      await deleteDesignImages(deps, { ownerId }, pseudonym);
      await eraseDesigns(deps, ownerId, pseudonym);
    },
  };
}
