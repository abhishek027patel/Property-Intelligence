import type { PropertyWorkspace } from "@/lib/domain/property";
import { samplePropertyWorkspace } from "@/lib/sample/sample-property";

/**
 * Property data boundary. Returns sample data until the Property and Report services exist (SSOT 53).
 * Replace the body with an API call; keep the signature.
 */
export async function getPropertyWorkspace(propertyId: string): Promise<PropertyWorkspace | null> {
  if (propertyId === samplePropertyWorkspace.property.id) return samplePropertyWorkspace;
  return null;
}
