"use client";

import { useSite } from "@/lib/site";

/** The announcement an admin set (Admin · Site). Nothing is shown without one, or without an API. */
export default function SiteBanner() {
  const announcement = useSite()?.announcement;
  if (!announcement) return null;
  return (
    <div className={`site-banner site-banner--${announcement.tone}`} role={announcement.tone === "warning" ? "alert" : "status"}>
      {announcement.text}
    </div>
  );
}
