"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@clerk/nextjs/server";
import { IdSchema } from "@/lib/validation";
import {
  getUserSchemeStates,
  listMyPublishedForCourse,
  publishScheme,
  rateScheme,
  recordSchemeCopy,
  reportScheme,
  withdrawScheme,
} from "@/lib/library/store";
import type { MyPublishedScheme, UserSchemeState } from "@/lib/library/types";
import type { UniversityId } from "@/lib/universities";

async function requireUserId(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");
  return userId;
}

function revalidateCourseLibraryPages(university: UniversityId, codePrefix: string) {
  revalidatePath("/library");
  revalidatePath(`/library/${university}/${codePrefix.toLowerCase()}`);
  revalidatePath("/sitemap.xml");
}

export async function publishSchemeAction(input: unknown): Promise<{ id: string; updated: boolean; hidden: boolean }> {
  const userId = await requireUserId();
  const res = await publishScheme(userId, input);
  revalidateCourseLibraryPages(res.university, res.codePrefix);
  return { id: res.id, updated: res.updated, hidden: res.hidden };
}

export async function withdrawSchemeAction(schemeId: string): Promise<boolean> {
  const userId = await requireUserId();
  const id = IdSchema.parse(schemeId);
  const res = await withdrawScheme(userId, id);
  if (!res) return false;
  revalidateCourseLibraryPages(res.university, res.codePrefix);
  return true;
}

export async function listMyPublishedForCourseAction(sourceCourseId: string): Promise<MyPublishedScheme[]> {
  const userId = await requireUserId();
  const id = IdSchema.parse(sourceCourseId);
  return listMyPublishedForCourse(userId, id);
}

export async function recordSchemeCopyAction(schemeId: string): Promise<boolean> {
  const userId = await requireUserId();
  const id = IdSchema.parse(schemeId);
  return recordSchemeCopy(userId, id);
}

export async function rateSchemeAction(
  schemeId: string,
  stars: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const userId = await requireUserId();
  return rateScheme(userId, { schemeId, stars });
}

export async function reportSchemeAction(
  schemeId: string,
  reason: string,
): Promise<{ hidden: boolean }> {
  const userId = await requireUserId();
  const res = await reportScheme(userId, { schemeId, reason });
  if (!res) throw new Error("Scheme not found");
  if (res.hidden) {
    revalidateCourseLibraryPages(res.university, res.codePrefix);
  }
  return { hidden: res.hidden };
}

export async function getUserSchemeStatesAction(
  schemeIds: string[],
): Promise<Record<string, UserSchemeState>> {
  const { userId } = await auth();
  if (!userId) return {};
  const valid = schemeIds.filter((id) => IdSchema.safeParse(id).success).slice(0, 50);
  return getUserSchemeStates(userId, valid);
}
