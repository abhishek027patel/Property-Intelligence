/** Pages each app is checked on. Sample data only: no sign-in, no API needed. */
const SAMPLE = "PI-IND-2026-000184";

export const TARGETS = {
  figma: {
    port: 3000,
    pages: ["/", "/properties/new", `/properties/${SAMPLE}`, `/properties/${SAMPLE}/report`, `/properties/${SAMPLE}/evidence`, `/properties/${SAMPLE}/documents`, `/properties/${SAMPLE}/costs`, `/properties/${SAMPLE}/passport`, `/properties/${SAMPLE}/assistant`, "/account", "/privacy"],
  },
  v0: {
    port: 3001,
    pages: ["/", "/properties/new", `/property/${SAMPLE}/intelligence`, `/property/${SAMPLE}/report`, `/property/${SAMPLE}/evidence`, `/property/${SAMPLE}/documents`, `/property/${SAMPLE}/cost`, `/property/${SAMPLE}/passport`, "/login"],
  },
  workforce: {
    port: 3002,
    pages: ["/", "/ops", "/schedule", "/reports", "/inspectors", "/catalogue", "/audit", "/inspector"],
  },
  partners: {
    port: 3003,
    pages: ["/", "/register", "/profile", "/leads", "/leads/QR-SAMPLE1", "/projects", "/projects/PRJ-SAMPLE"],
  },
  studio: {
    port: 3004,
    pages: ["/", "/d/DES-SAMPLE", "/d/DES-SAMPLE-REPORT"],
  },
};

export const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];
