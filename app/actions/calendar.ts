"use server";

import { randomBytes } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { neon } from "@neondatabase/serverless";
import { DEFAULT_4_SCALE } from "@/lib/gpa-scales";
import { fetchRemoteIcs, validateRemoteIcsUrl } from "@/lib/remote-ics";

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

  const validated = validateRemoteIcsUrl(String(rawUrl));
  if (!validated.ok) return { error: validated.error };

  return fetchRemoteIcs(validated.url);
}
