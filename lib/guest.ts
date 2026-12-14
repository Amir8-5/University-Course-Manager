import { cookies } from "next/headers";

/** Set by "Try without an account". Guests' courses live in this browser's localStorage. */
export const GUEST_COOKIE = "cm_guest";

export async function isGuest(): Promise<boolean> {
  return (await cookies()).get(GUEST_COOKIE)?.value === "1";
}
