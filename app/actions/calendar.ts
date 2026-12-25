"use server";

import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";
import { isPrivateOrReservedIp, validateRemoteIcsUrl } from "@/lib/calendar-ics";
import { DEFAULT_4_SCALE } from "@/lib/gpa-scales";

const MAX_ICS_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;

const sql = neon(process.env.UNIVERSITY_DATABASE_URL || process.env.DATABASE_URL!, {
  fetchOptions: { cache: "no-store" },
});

async function requireUserId(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");
  return userId;
}

function generateCalendarToken(): string {
  return randomBytes(24).toString("hex");
}

export async function getOrCreateCalendarTokenAction(): Promise<string> {
  const userId = await requireUserId();

  const existing = await sql`
    SELECT calendar_token
    FROM user_settings
    WHERE user_id = ${userId}
  `;
  if (existing.length > 0 && typeof existing[0].calendar_token === "string") {
    return existing[0].calendar_token;
  }

  const candidate = generateCalendarToken();
  const [row] = await sql`
    INSERT INTO user_settings (user_id, gpa_scale_type, gpa_grades, calendar_token)
    VALUES (${userId}, '4.0', ${JSON.stringify(DEFAULT_4_SCALE)}::jsonb, ${candidate})
    ON CONFLICT (user_id) DO UPDATE
    SET calendar_token = COALESCE(user_settings.calendar_token, EXCLUDED.calendar_token)
    RETURNING calendar_token
  `;

  return row.calendar_token as string;
}

export async function rotateCalendarTokenAction(): Promise<string> {
  const userId = await requireUserId();
  const token = generateCalendarToken();

  const [row] = await sql`
    INSERT INTO user_settings (user_id, gpa_scale_type, gpa_grades, calendar_token)
    VALUES (${userId}, '4.0', ${JSON.stringify(DEFAULT_4_SCALE)}::jsonb, ${token})
    ON CONFLICT (user_id) DO UPDATE
    SET calendar_token = EXCLUDED.calendar_token
    RETURNING calendar_token
  `;

  return row.calendar_token as string;
}

export async function fetchRemoteIcsAction(
  rawUrl: string,
): Promise<{ text: string } | { error: string }> {
  await requireUserId();

  const validated = validateRemoteIcsUrl(rawUrl);
  if (!validated.ok) return { error: validated.error };

  const hostname = validated.url.hostname.replace(/^\[|\]$/g, "");
  let resolved: { address: string }[];
  try {
    resolved = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    return { error: "Could not resolve calendar host." };
  }
  if (resolved.length === 0 || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    return { error: "Calendar URL resolves to a blocked or private address." };
  }

  let response: Response;
  try {
    response = await fetch(validated.url.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "text/calendar, text/plain;q=0.9" },
    });
  } catch {
    return { error: "Could not fetch the calendar feed. Check the URL and try again." };
  }

  if (!response.ok) {
    return { error: `Calendar feed returned HTTP ${response.status}.` };
  }

  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_ICS_BYTES) {
    return { error: "Calendar feed exceeds the 2 MB size limit." };
  }

  const reader = response.body?.getReader();
  if (!reader) return { error: "Calendar feed returned an empty response." };

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_ICS_BYTES) {
        await reader.cancel();
        return { error: "Calendar feed exceeds the 2 MB size limit." };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "Failed while reading the calendar feed." };
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(combined);
  if (!text.includes("BEGIN:VCALENDAR")) {
    return { error: "The URL did not return a valid iCalendar (.ics) file." };
  }

  return { text };
}
