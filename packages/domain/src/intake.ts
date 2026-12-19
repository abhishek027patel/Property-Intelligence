/** Adding a property (SSOT 84): the choices every intake shows (both websites, the customer app) and the API accepts. */
export const INTAKE_PROPERTY_TYPES = ["Apartment", "Independent home", "Villa", "Plot / land"] as const;
export type IntakePropertyType = (typeof INTAKE_PROPERTY_TYPES)[number];

export const INTAKE_INTENTS = ["Considering purchase", "Already own it", "Preparing to sell", "Advising a client"] as const;
export type IntakeIntent = (typeof INTAKE_INTENTS)[number];

/** How the customer identifies the property: a listing link (kept for reference, not read), an address, or a PI id. */
export const INTAKE_SOURCES = [
  { mode: "address", label: "Address", hint: "An approximate address or project name is enough to begin." },
  { mode: "url", label: "Listing link", hint: "Kept for reference; add the key details yourself (listing pages are not read automatically)." },
  { mode: "id", label: "Property ID", hint: "Shown on reports, Passports and shared records, e.g. BLR-00421." },
] as const;
export type IntakeSourceMode = (typeof INTAKE_SOURCES)[number]["mode"];

/** What the customer confirms before the property record is created (the websites show the same sentence). */
export const INTAKE_CONSENT = "By continuing, you confirm you are authorized to upload the information provided.";
