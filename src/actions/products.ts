"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { enqueue } from "@/lib/queue";
import { QUEUES } from "@/worker/jobs/types";

export type ProductInput = {
  name: string;
  description: string;
  url?: string;
  targetAudience?: string;
};

export async function createProduct(input: ProductInput) {
  const [product] = await db
    .insert(tables.products)
    .values({
      name: input.name.trim(),
      description: input.description.trim(),
      url: input.url?.trim() || null,
      targetAudience: input.targetAudience?.trim() || null,
    })
    .returning();

  await audit("product.created", { entityType: "product", entityId: product.id });
  // Kick off keyword generation + subreddit discovery for the new product.
  await enqueue(QUEUES.generateKeywords, { productId: product.id });
  revalidatePath("/products");
  return product.id;
}

export async function updateProduct(id: string, input: ProductInput) {
  await db
    .update(tables.products)
    .set({
      name: input.name.trim(),
      description: input.description.trim(),
      url: input.url?.trim() || null,
      targetAudience: input.targetAudience?.trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(tables.products.id, id));
  await audit("product.updated", { entityType: "product", entityId: id });
  revalidatePath("/products");
  revalidatePath(`/products/${id}`);
}

export async function setProductActive(id: string, isActive: boolean) {
  await db
    .update(tables.products)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(tables.products.id, id));
  await audit(isActive ? "product.activated" : "product.archived", {
    entityType: "product",
    entityId: id,
  });
  revalidatePath("/products");
}

export async function setProductAutopilot(id: string, enabled: boolean) {
  await db
    .update(tables.products)
    .set({ autopilotEnabled: enabled, updatedAt: new Date() })
    .where(eq(tables.products.id, id));
  revalidatePath(`/products/${id}`);
}

export async function deleteProduct(id: string) {
  await db.delete(tables.products).where(eq(tables.products.id, id));
  await audit("product.deleted", { entityType: "product", entityId: id });
  revalidatePath("/products");
}

export async function regenerateKeywords(productId: string) {
  await enqueue(QUEUES.generateKeywords, { productId });
  revalidatePath(`/products/${productId}`);
}

export async function discoverSubreddits(productId: string) {
  await enqueue(QUEUES.discoverSubreddits, { productId });
  revalidatePath(`/products/${productId}`);
}

export async function addKeyword(
  productId: string,
  phrase: string,
  kind: "match_phrase" | "search_query" | "negative",
) {
  await db
    .insert(tables.keywords)
    .values({ productId, phrase: phrase.trim().toLowerCase(), kind, source: "manual" })
    .onConflictDoNothing();
  revalidatePath(`/products/${productId}`);
}

export async function removeKeyword(id: string, productId: string) {
  await db.delete(tables.keywords).where(eq(tables.keywords.id, id));
  revalidatePath(`/products/${productId}`);
}

export async function toggleKeyword(id: string, productId: string, isActive: boolean) {
  await db
    .update(tables.keywords)
    .set({ isActive })
    .where(and(eq(tables.keywords.id, id), eq(tables.keywords.productId, productId)));
  revalidatePath(`/products/${productId}`);
}
