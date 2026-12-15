import type { NextFunction, Request, Response } from "express";
import { featureOffMessage, FEATURES, type FeatureKey, type Features } from "../domain/site.ts";
import { ProblemError } from "./problem.ts";

/** Feature switches (SSOT 140.4 Admin): refused by the API when off, not only hidden in the apps. */
export type FeatureSource = () => Promise<Features>;

export function featureOff(key: FeatureKey): ProblemError {
  return new ProblemError(503, "feature-off", `${FEATURES[key].label} is switched off`, featureOffMessage(key));
}

export async function requireFeature(features: FeatureSource | undefined, key: FeatureKey): Promise<void> {
  if (features && !(await features())[key]) throw featureOff(key);
}

/** Middleware form, for a route that is only ever the switched feature. */
export function featureGate(features: FeatureSource | undefined, key: FeatureKey) {
  return (_req: Request, _res: Response, next: NextFunction) => {
    requireFeature(features, key).then(() => next(), next);
  };
}
