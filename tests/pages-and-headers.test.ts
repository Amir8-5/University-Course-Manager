import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/LibrarySearchClient", () => ({ LibrarySearchClient: () => null }));
vi.mock("@/lib/library/store", () => ({ searchLibrary: vi.fn(async () => ({ entries: [], hasMore: false })) }));

import LibraryPage from "@/app/library/page";
import nextConfig from "@/next.config";

describe("/library", () => {
  it("uses the first value when a parameter is repeated instead of crashing", async () => {
    const page = await LibraryPage({ searchParams: Promise.resolve({ q: [" csc384 ", "b"], u: ["uoft", "x"] }) });
    expect(page.props).toMatchObject({ initialQuery: "csc384", initialUniversity: "uoft" });
  });
});

describe("security headers", () => {
  it("are sent for every path and stop other sites framing the app", async () => {
    const [rule] = await nextConfig.headers!();
    const headers = Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
    expect(rule.source).toBe("/:path*");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
  });
});
