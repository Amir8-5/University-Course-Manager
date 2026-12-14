/** Who sees the landing page, the dashboard or a course, and the guest cookie's lifecycle. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, jar, redirectMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  jar: new Map<string, { value: string; options?: Record<string, unknown> }>(),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: () => authMock() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => void jar.set(name, { value, options }),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/app/actions/db", () => ({}));
vi.mock("@/components/Dashboard", () => ({ Dashboard: () => null }));
vi.mock("@/components/Landing", () => ({ Landing: () => null }));
vi.mock("@/components/CourseDetail", () => ({ CourseDetail: () => null }));

import Home from "@/app/page";
import CoursePage from "@/app/course/[id]/page";
import { endGuestAction, startGuestAction } from "@/app/actions/guest";
import { Dashboard } from "@/components/Dashboard";
import { Landing } from "@/components/Landing";
import { CourseDetail } from "@/components/CourseDetail";
import { GUEST_COOKIE } from "@/lib/guest";

const params = Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" });

beforeEach(() => {
  jar.clear();
  redirectMock.mockClear();
  authMock.mockResolvedValue({ userId: null });
});

describe("home page", () => {
  it("shows the landing page to a visitor", async () => {
    expect((await Home()).type).toBe(Landing);
  });

  it("shows the dashboard to a guest and to a signed-in user", async () => {
    jar.set(GUEST_COOKIE, { value: "1" });
    expect((await Home()).type).toBe(Dashboard);

    jar.clear();
    authMock.mockResolvedValue({ userId: "user_1" });
    expect((await Home()).type).toBe(Dashboard);
  });
});

describe("course page", () => {
  it("sends a visitor to the landing page", async () => {
    await expect(CoursePage({ params })).rejects.toThrow("NEXT_REDIRECT /");
  });

  it("opens for a guest", async () => {
    jar.set(GUEST_COOKIE, { value: "1" });
    expect((await CoursePage({ params })).type).toBe(CourseDetail);
  });
});

describe("guest cookie", () => {
  it("is set for a year, out of reach of scripts, by 'Try without an account'", async () => {
    await expect(startGuestAction()).rejects.toThrow("NEXT_REDIRECT /");
    expect(jar.get(GUEST_COOKIE)).toMatchObject({
      value: "1",
      options: { path: "/", maxAge: 31536000, httpOnly: true, sameSite: "lax" },
    });
  });

  it("is cleared once the guest signs in", async () => {
    jar.set(GUEST_COOKIE, { value: "1" });
    await endGuestAction();
    expect(jar.has(GUEST_COOKIE)).toBe(false);
  });
});
