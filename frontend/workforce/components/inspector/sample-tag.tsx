"use client";

import { usingApi } from "@/lib/api/client";

export default function SampleTag() {
  return usingApi ? null : <span className="sample-tag">Sample jobs</span>;
}
