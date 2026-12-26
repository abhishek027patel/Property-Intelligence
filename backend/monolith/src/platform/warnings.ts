import { CircuitOpenError } from "./circuit-breaker.ts";

/** One line a minute at most, and none for calls the breaker held back. */
export function warnings(msg: string, now: () => number = Date.now): (error: unknown) => void {
  let last = 0;
  return (error) => {
    if (error instanceof CircuitOpenError || now() - last < 60_000) return;
    last = now();
    console.warn(JSON.stringify({ level: "warn", msg, error: error instanceof Error ? error.message : String(error) }));
  };
}
