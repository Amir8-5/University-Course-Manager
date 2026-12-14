'use server';

import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import { z } from 'zod';
import { GUEST_COOKIE } from '@/lib/guest';
import { withFreshIds } from '@/lib/course-ids';
import { MAX_GUEST_COURSES_PER_MOVE } from '@/lib/browser-repository';
import { CourseSchema, GpaScaleSchema } from '@/lib/validation';
import { fetchGpaScaleAction, saveCourseAction, saveGpaScaleAction } from './db';

/** "Try without an account": remembers the choice for a year and opens the dashboard. */
export async function startGuestAction() {
  (await cookies()).set(GUEST_COOKIE, '1', {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
  redirect('/');
}

/**
 * Called once a guest signs in, so that signing out later leads to the landing page.
 * The guest's courses stay in the browser; "Try without an account" shows them again.
 */
export async function endGuestAction() {
  (await cookies()).delete(GUEST_COOKIE);
}

/**
 * Moves a guest's courses (and GPA scale, if the account has none) into the signed-in
 * account. Each course is saved in its own transaction under new ids derived from the
 * user and the guest id, so moving the same course again overwrites it instead of
 * adding a copy, and no id can clash with another user's.
 */
export async function moveGuestCoursesAction(courses: unknown, gpaScale: unknown): Promise<{ moved: number }> {
  const { userId } = await auth();
  if (!userId) throw new Error('Unauthorized');

  const parsed = z.array(CourseSchema).max(MAX_GUEST_COURSES_PER_MOVE).parse(courses);
  for (const course of parsed) {
    await saveCourseAction(withFreshIds(course, (guestId) => movedId(userId, guestId)));
  }

  const scale = GpaScaleSchema.safeParse(gpaScale);
  if (scale.success && (await fetchGpaScaleAction()) === null) {
    await saveGpaScaleAction(scale.data.scaleType, scale.data.grades);
  }
  return { moved: parsed.length };
}

/** A name-based (version 5 layout) UUID from the user and the guest id. */
function movedId(userId: string, guestId: string): string {
  const h = createHash('sha256').update(`guest-move\n${userId}\n${guestId}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
