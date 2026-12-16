"use client";

import { useEffect } from "react";
import { listenForErrors } from "@pi/web-auth/client-errors";

/** Reports errors outside rendering (event handlers, promises) to this app's /client-errors route. Renders nothing. */
export default function ErrorReporter() {
  useEffect(() => listenForErrors("workforce"), []);
  return null;
}
