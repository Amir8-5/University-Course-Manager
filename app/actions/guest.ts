'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { GUEST_COOKIE } from '@/lib/guest';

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
