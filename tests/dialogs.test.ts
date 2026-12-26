// @vitest-environment jsdom
/** Clicks through dialogs in a simulated browser, for bugs that only show up after the first render. */
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
const parse = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/db", () => ({ saveCourseAction: vi.fn(async () => {}) }));
vi.mock("@/app/actions/library", () => ({ recordSchemeCopyAction: vi.fn(async () => true) }));
vi.mock("@/app/actions/calendar", () => ({ getOrCreateCalendarTokenAction: vi.fn(), rotateCalendarTokenAction: vi.fn(), fetchRemoteIcsAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@clerk/nextjs", () => ({ SignInButton: ({ children }: { children?: unknown }) => children ?? null }));
vi.mock("@/lib/syllabus/use-syllabus-parse", async () => {
  const { useState } = await import("react");
  return {
    useSyllabusParse: () => {
      const [error, setError] = useState<string | null>(null);
      return { loading: false, error, setError, parse: () => parse(setError) };
    },
  };
});

import { getOrCreateCalendarTokenAction } from "@/app/actions/calendar";
import { AddCourseDialog } from "@/components/AddCourseDialog";
import { CalendarSyncDialog } from "@/components/CalendarSyncDialog";
import { DraftTextInput } from "@/components/DraftTextInput";
import { ExcelControls } from "@/components/ExcelControls";
import { combineSaveStatus } from "@/components/SaveIndicator";
import { buildGradeTrackerWorkbook } from "@/lib/excel/export";
import { useCoursesStore } from "@/lib/store";
import { makeCourse, makeItem } from "./fixtures";

const token = vi.mocked(getOrCreateCalendarTokenAction);
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ entries: [] }))));
  push.mockReset();
  parse.mockReset();
  token.mockReset();
  useCoursesStore.setState({ courses: [], ownerId: "u", loadStatus: "ready", storage: "account" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (el: ReactElement) => act(async () => root.render(el));
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;
const click = (label: string) => act(async () => button(label).click());
async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("CalendarSyncDialog", () => {
  const link = () => host.querySelector<HTMLInputElement>('[aria-label="Live calendar subscription URL"]')!.value;

  it("shows the live link once it arrives", async () => {
    let arrive: (link: string) => void = () => {};
    token.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    await render(createElement(CalendarSyncDialog, { defaultOpen: true }));
    expect(link()).toMatch(/Loading/);

    await act(async () => arrive("a".repeat(48)));
    expect(link()).toBe(`${location.origin}/api/calendar/${"a".repeat(48)}`);
    expect(token).toHaveBeenCalledTimes(1);
  });

  it("says so when the link can't be loaded, instead of loading forever", async () => {
    token.mockRejectedValue(new Error("offline"));
    await render(createElement(CalendarSyncDialog, { defaultOpen: true }));
    expect(host.textContent).toContain("Could not load your live calendar link.");
    expect(link()).toBe("");
  });
});

describe("AddCourseDialog", () => {
  it("fills in the course it kept when a syllabus read fails and is retried", async () => {
    parse.mockImplementation(async (setError: (e: string) => void) => (setError("Daily limit reached."), null));
    await render(createElement(AddCourseDialog));
    await click("Add course");
    await type(host.querySelector<HTMLInputElement>("input[required]")!, "Intro to AI");
    await click("Syllabus (optional)");
    await type(host.querySelector("textarea")!, "Final exam 100%");
    await click("Save and read syllabus");
    await click("Save and read syllabus");

    expect(useCoursesStore.getState().courses).toHaveLength(1);
    expect(host.textContent).toContain("Your course was added.");

    parse.mockResolvedValue({
      truncated: false,
      preview: {
        categories: [],
        items: [makeItem({ name: "Final", weight: 100 })],
        schemes: [],
        finalCategoryId: null,
        finalExamRule: null,
        warnings: [],
        notes: [],
      },
    });
    await click("Save and read syllabus");
    const { courses } = useCoursesStore.getState();
    expect(courses).toHaveLength(1);
    expect(courses[0].items.map((i) => i.name)).toEqual(["Final"]);
    expect(push).toHaveBeenCalledWith(`/course/${courses[0].id}`);
  });
});

describe("DraftTextInput", () => {
  it("lets a space be typed at the end of a title the store trims", async () => {
    const course = makeCourse({ title: "Intro" });
    useCoursesStore.setState({ courses: [course] });
    function Title() {
      const title = useCoursesStore((s) => s.courses[0].title);
      const onValueChange = (value: string) => useCoursesStore.getState().updateCourseMeta(course.id, { title: value });
      return createElement(DraftTextInput, { value: title, onValueChange });
    }
    await render(createElement(Title));
    const input = host.querySelector("input")!;
    await act(async () => input.focus());
    await type(input, "Intro ");
    expect(input.value).toBe("Intro ");
    await type(input, "Intro to AI ");
    await act(async () => input.blur());
    expect(input.value).toBe("Intro to AI");
  });
});

describe("ExcelControls", () => {
  it("imports bonus points and pass/fail along with the grading", async () => {
    const good = makeCourse({ title: "Good", code: "AAA100", passFail: true, items: [makeItem({ name: "Final", weight: 100 })] });
    good.grading.bonusPoints = 3;
    const wb = await buildGradeTrackerWorkbook({ courses: [good] });
    const file = new File([(await wb.xlsx.writeBuffer()) as BlobPart], "g.xlsx");
    file.arrayBuffer ??= async () => (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    await render(createElement(ExcelControls));
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(host.textContent).toContain("Import selected");
    }, 15_000);
    await click("Import selected");

    const [course] = useCoursesStore.getState().courses;
    expect(course).toMatchObject({ title: "Good", code: "AAA100", passFail: true });
    expect(course.grading.bonusPoints).toBe(3);
    // Item IDs are unique across the database, so a new course can't reuse the file's.
    expect(course.items[0].id).not.toBe(good.items[0].id);
  });
});

describe("combineSaveStatus", () => {
  it("shows a failure from any of the queues first", () => {
    expect(combineSaveStatus(["saved", "error", "saving"])).toBe("error");
    expect(combineSaveStatus(["saved", "saving", "idle"])).toBe("saving");
    expect(combineSaveStatus(["idle", "saved", "idle"])).toBe("saved");
    expect(combineSaveStatus(["idle", "idle", "idle"])).toBe("idle");
  });
});
