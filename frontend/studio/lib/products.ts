"use client";

import type { ProductSearch, ProductType, ShownProduct } from "@pi/domain/catalog";
import { api } from "@/lib/designs";
import { usingApi } from "@/lib/config";

/** The product catalogue (backend/contracts/openapi, /v1/design-products). Sample mode has none: we do not make products up. */
export async function findProducts(q: ProductSearch & { type: ProductType }): Promise<ShownProduct[]> {
  if (!usingApi) return [];
  const query = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v === null || v === undefined ? [] : [[k, String(v)] as [string, string]])));
  return (await api<{ products: ShownProduct[] }>(`/v1/design-products?${query}`)).data.products;
}
/** The products a design uses, as they are now. One that is no longer offered is missing from the answer. */
export async function productsById(ids: readonly string[]): Promise<ShownProduct[]> {
  if (!usingApi || !ids.length) return [];
  return (await api<{ products: ShownProduct[] }>(`/v1/design-products/chosen?ids=${ids.join(",")}`)).data.products;
}

/** Smaller pictures for phones, small screens and devices with little memory. */
const small = () => matchMedia("(pointer: coarse), (max-width: 900px)").matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
/** The 3D file, from the Studio's own address. The version is in the address, so the browser may keep its copy. */
export async function modelFile(productId: string, version: string): Promise<Uint8Array> {
  const { data } = await api<Blob>(`/v1/design-products/${encodeURIComponent(productId)}/model/${small() ? "phone" : "full"}?v=${encodeURIComponent(version)}`, { as: "blob" });
  return new Uint8Array(await data.arrayBuffer());
}
