/**
 * Photos kept with a design (SSOT 137.13, 59). Homes are private: a photo is kept only after the customer agreed, only
 * they can open it, its location data is removed before it is stored, and it goes when they delete it, the design or
 * their account. Keeping a photo sends it to no AI service; that would need its own agreement (studio-3d-plan phase 4).
 */
export const DESIGN_IMAGE_PURPOSES = { ROOM: "A room in my home", FLOOR_PLAN: "My floor plan", STYLE: "A style I like" } as const;
export type DesignImagePurpose = keyof typeof DESIGN_IMAGE_PURPOSES;
export const DESIGN_IMAGE_LIMIT = 20;

/** Draft wording, to be checked by a lawyer. Change the version with the words: each photo keeps the version agreed to. */
export const DESIGN_IMAGE_CONSENT = {
  version: "design-images-draft-2026-12-23",
  points: [
    "We keep these photos with this design. Only you can open them.",
    "We remove the place, time and phone details from each photo before we keep it.",
    "They are not sent to any AI service and not used to train AI. We would ask you first.",
    "You can delete a photo at any time. Deleting the design or your account deletes them all.",
  ],
  advice: "Please leave out people, papers and anything that shows your address.",
} as const;

export type DesignImage = {
  id: string; designId: string; ownerId: string; purpose: DesignImagePurpose;
  /** Empty once the file is gone. */
  objectKey: string; type: string; width: number; height: number; bytes: number; sha256: string;
  consent: { version: string; at: string }; createdAt: string; state: "ACTIVE" | "DELETED";
};
/** For the owner's screen: no storage names. */
export const shownImage = ({ id, purpose, width, height, bytes, createdAt }: DesignImage) => ({ id, purpose, width, height, bytes, createdAt });
export type ShownImage = ReturnType<typeof shownImage>;
/** What stays after the file is deleted: that there was a photo, and when it was agreed to. */
export const clearedImage = (i: DesignImage): DesignImage => ({ ...i, objectKey: "", sha256: "", width: 0, height: 0, bytes: 0, state: "DELETED" });
