import { NextResponse } from "next/server";
import { isCodeQuery } from "@/lib/library/code";
import { checkLibraryRateLimit, clientIpFromRequest } from "@/lib/library/rate-limit";
import { SearchLibraryParamsSchema } from "@/lib/library/schema";
import { searchLibrary } from "@/lib/library/store";

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
};

export async function GET(request: Request) {
  const limit = checkLibraryRateLimit(clientIpFromRequest(request));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please try again in a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const { searchParams } = new URL(request.url);
  const parsed = SearchLibraryParamsSchema.safeParse({
    u: searchParams.get("u") ?? "uoft",
    q: searchParams.get("q") ?? "",
    page: searchParams.get("page") ?? "1",
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid search parameters." }, { status: 400 });
  }

  const { u, q, page } = parsed.data;
  if (!isCodeQuery(q) && q.length < 3) {
    return NextResponse.json({ entries: [], hasMore: false }, { headers: CACHE_HEADERS });
  }

  const result = await searchLibrary({ university: u, query: q, page });
  return NextResponse.json(result, { headers: CACHE_HEADERS });
}
