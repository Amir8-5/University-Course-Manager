import { NextResponse } from "next/server";
import { checkLibraryRateLimit, clientIpFromRequest } from "@/lib/library/rate-limit";
import { getPublishedEntry } from "@/lib/library/store";
import { IdSchema } from "@/lib/validation";

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
};

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const limit = checkLibraryRateLimit(clientIpFromRequest(request));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please try again in a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const { id } = await context.params;
  if (!IdSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid scheme id." }, { status: 400 });
  }

  const entry = await getPublishedEntry(id);
  if (!entry) {
    return NextResponse.json({ error: "Scheme not found." }, { status: 404 });
  }

  return NextResponse.json(entry, { headers: CACHE_HEADERS });
}
