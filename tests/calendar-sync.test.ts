import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeCourse, makeItem } from "./fixtures";
import { migration, pglite as holder } from "./pglite-neon";

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));

vi.mock("@clerk/nextjs/server", () => ({ auth: () => authMock() }));
vi.mock("@neondatabase/serverless", async () => (await import("./pglite-neon")).neonOnPGlite());

import { getOrCreateCalendarTokenAction, rotateCalendarTokenAction } from "@/app/actions/calendar";
import { saveCourseAction, saveTaskAction } from "@/app/actions/db";
import { GET as getCalendarFeed } from "@/app/api/calendar/[token]/route";
import {
  buildIcsCalendar,
  parseIcsEvents,
} from "@/lib/calendar-ics";
import { isPrivateOrReservedIp, validateRemoteIcsUrl } from "@/lib/remote-ics";
import type { StudentTask } from "@/lib/types";

describe("lib/calendar-ics", () => {
  it("builds valid RFC 5545 output with CRLF, folding, escaping, and round-trips through parser", () => {
    const longNote = "Bring laptop, calculator; review chapters 1, 2, 3 and 4\\5 before the exam! ".repeat(3);
    const active = makeCourse({
      code: "CSC384H1",
      title: "Introduction to Artificial Intelligence",
      status: "in_progress",
      items: [
        makeItem({
          id: "11111111-1111-4111-8111-111111111111",
          name: "Assignment 1; Search, Heuristics",
          weight: 15,
          dueDate: "2026-10-15",
          workStatus: "in_progress",
        }),
        makeItem({
          name: "Undated Quiz",
          weight: 5,
          dueDate: null,
        }),
      ],
    });
    const completed = makeCourse({
      code: "CSC207H1",
      title: "Software Design",
      status: "completed",
      finalPercent: 88,
      items: [makeItem({ name: "Old Final", dueDate: "2026-04-20", score: 88, workStatus: "graded" })],
    });
    const task: StudentTask = {
      id: "22222222-2222-4222-8222-222222222222",
      courseId: active.id,
      title: "Read lecture notes",
      dueDate: "2026-10-20",
      status: "todo",
      priority: "high",
      notes: longNote,
    };
    const generalTask: StudentTask = {
      id: "33333333-3333-4333-8333-333333333333",
      courseId: null,
      title: "Submit scholarship form",
      dueDate: "2026-11-01",
      status: "todo",
      priority: "medium",
      notes: "",
    };

    const ics = buildIcsCalendar([active, completed], [task, generalTask], {
      calendarName: "Fall 2026 Deadlines",
      now: new Date("2026-10-01T12:34:56Z"),
    });

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
    expect(ics).toContain("DTSTAMP:20261001T123456Z\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261015\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20261016\r\n");
    expect(ics).toContain("UID:grade-11111111-1111-4111-8111-111111111111@course-manager\r\n");
    expect(ics).toContain("UID:task-22222222-2222-4222-8222-222222222222@course-manager\r\n");
    expect(ics).not.toContain("Undated Quiz");
    expect(ics).not.toContain("Old Final");
    expect(ics).toContain("SUMMARY:[CSC384H1] Assignment 1\\; Search\\, Heuristics\r\n");

    // Every physical line fits within 75 octets.
    const physicalLines = ics.split("\r\n").filter(Boolean);
    for (const line of physicalLines) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }

    const parsed = parseIcsEvents(ics, [active, completed], [task, generalTask]);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      uid: "grade-11111111-1111-4111-8111-111111111111@course-manager",
      summary: "[CSC384H1] Assignment 1; Search, Heuristics",
      dueDate: "2026-10-15",
      matchedCourseId: active.id,
      alreadyExists: true,
    });
    expect(parsed[1]).toMatchObject({
      uid: "task-22222222-2222-4222-8222-222222222222@course-manager",
      dueDate: "2026-10-20",
      matchedCourseId: active.id,
      alreadyExists: true,
    });
    expect(parsed[1].description).toContain("Bring laptop, calculator; review chapters 1, 2, 3");
    expect(parsed[2]).toMatchObject({
      summary: "Submit scholarship form",
      dueDate: "2026-11-01",
      matchedCourseId: null,
      alreadyExists: true,
    });
  });

  it("parses date/datetime/TZID/DUE forms, matches codes preferring active courses, flags duplicates, and caps at 250", () => {
    const active = makeCourse({
      code: "CSC384H1",
      title: "Artificial Intelligence",
      status: "in_progress",
      items: [makeItem({ name: "Midterm Exam", dueDate: "2026-10-22" })],
    });
    const oldSameTitle = makeCourse({
      code: "CSC384Y1",
      title: "Artificial Intelligence",
      status: "completed",
      finalPercent: 80,
    });

    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:e1",
      "DTSTART;TZID=America/Toronto:20261022T180000",
      "SUMMARY:Midterm Exam",
      "DESCRIPTION:CSC 384 room BA1160",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:e2",
      "DTSTART:20261103T235900Z",
      "SUMMARY:Project Milestone - Artificial",
      " Intelligence",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:e3",
      "DUE;VALUE=DATE:20261110",
      "SUMMARY:VTODO-style reminder",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:e4",
      "DTSTART:20261205T090000",
      "SUMMARY:Local datetime event",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:bad-date",
      "DTSTART;VALUE=DATE:20260230",
      "SUMMARY:Invalid Feb 30",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseIcsEvents(ics, [oldSameTitle, active]);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({
      uid: "e1",
      dueDate: "2026-10-22",
      matchedCourseId: active.id,
      alreadyExists: true,
    });
    expect(parsed[1]).toMatchObject({
      uid: "e2",
      summary: "Project Milestone - ArtificialIntelligence",
      dueDate: "2026-11-03",
      matchedCourseId: active.id,
      alreadyExists: false,
    });
    expect(parsed[2]).toMatchObject({ uid: "e3", dueDate: "2026-11-10", matchedCourseId: null });
    expect(parsed[3]).toMatchObject({ uid: "e4", dueDate: "2026-12-05", matchedCourseId: null });

    const many = [
      "BEGIN:VCALENDAR",
      ...Array.from(
        { length: 270 },
        (_, i) => `BEGIN:VEVENT\r\nUID:m-${i}\r\nDTSTART;VALUE=DATE:20261010\r\nSUMMARY:Item ${i}\r\nEND:VEVENT`,
      ),
      "END:VCALENDAR",
    ].join("\r\n");
    expect(parseIcsEvents(many, [])).toHaveLength(250);
  });

  it("puts a UTC deadline on the day it falls on where the student is", () => {
    vi.stubEnv("TZ", "America/Toronto");
    // 11:59 pm on October 15 in Toronto, as an LMS exports it.
    const ics = "BEGIN:VEVENT\r\nUID:u\r\nDTSTART:20261016T035900Z\r\nSUMMARY:A1\r\nEND:VEVENT";
    expect(parseIcsEvents(ics, [])[0].dueDate).toBe("2026-10-15");
    vi.unstubAllEnvs();
  });

  it("unescapes text in one pass and ignores an alarm's own description", () => {
    const [event] = parseIcsEvents(
      [
        "BEGIN:VEVENT",
        "UID:u",
        "DTSTART;VALUE=DATE:20261015",
        "SUMMARY:Lab\\, part 1",
        "DESCRIPTION:Save to C:\\\\new\\nthen submit",
        "BEGIN:VALARM",
        "DESCRIPTION:Reminder",
        "SUMMARY:Alarm",
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n"),
      [],
    );
    expect(event.summary).toBe("Lab, part 1");
    expect(event.description).toBe("Save to C:\\new\nthen submit");
  });

  it("validates remote calendar URLs and blocks SSRF-prone targets", () => {
    const webcal = validateRemoteIcsUrl("webcal://q.utoronto.ca/feeds/calendars/user_abc.ics");
    expect(webcal.ok).toBe(true);
    if (webcal.ok) {
      expect(webcal.url.href).toBe("https://q.utoronto.ca/feeds/calendars/user_abc.ics");
    }

    expect(validateRemoteIcsUrl("https://canvas.example.edu:443/cal.ics").ok).toBe(true);

    const blocked = [
      "",
      "not-a-url",
      "http://q.utoronto.ca/cal.ics",
      "https://user:pass@q.utoronto.ca/cal.ics",
      "https://q.utoronto.ca:8443/cal.ics",
      "https://localhost/cal.ics",
      "https://sub.localhost/cal.ics",
      "https://printer.local/cal.ics",
      "https://metadata.internal/cal.ics",
      "https://0.0.0.0/cal.ics",
      "https://10.0.0.1/cal.ics",
      "https://127.0.0.1/cal.ics",
      "https://169.254.169.254/latest/meta-data/",
      "https://172.16.5.4/cal.ics",
      "https://192.168.1.1/cal.ics",
      "https://[::1]/cal.ics",
      "https://[fc00::1]/cal.ics",
      "https://[fd12:3456::1]/cal.ics",
      "https://[fe80::1]/cal.ics",
      "https://[::ffff:127.0.0.1]/cal.ics",
    ];
    for (const url of blocked) {
      expect(validateRemoteIcsUrl(url).ok, url).toBe(false);
    }

    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("172.32.0.1")).toBe(false);
    expect(isPrivateOrReservedIp("172.31.255.255")).toBe(true);
    expect(isPrivateOrReservedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });
});

describe("005_calendar_feed migration, token actions, and live ICS route", () => {
  beforeEach(async () => {
    holder.db = new PGlite();
    await holder.db.exec(migration("000_initial.sql"));
    await holder.db.exec(migration("001_grading.sql"));
    await holder.db.exec(migration("003_generalize_core.sql"));
    await holder.db.exec(migration("004_tasks_and_work_status.sql"));
    await holder.db.exec(migration("005_calendar_feed.sql"));
    await holder.db.exec(migration("005_calendar_feed.sql")); // idempotent
    authMock.mockResolvedValue({ userId: "user_1" });
  });

  it("creates, reuses, and rotates calendar tokens even without an existing user_settings row", async () => {
    const first = await getOrCreateCalendarTokenAction();
    expect(first).toMatch(/^[a-f0-9]{48}$/);

    const second = await getOrCreateCalendarTokenAction();
    expect(second).toBe(first);

    const rotated = await rotateCalendarTokenAction();
    expect(rotated).toMatch(/^[a-f0-9]{48}$/);
    expect(rotated).not.toBe(first);

    // Confirm default gpa_scale_type row was created cleanly.
    const rows = await holder.db!.query<{ gpa_scale_type: string; calendar_token: string }>(
      `SELECT gpa_scale_type, calendar_token FROM user_settings WHERE user_id = 'user_1'`,
    );
    expect(rows.rows).toEqual([{ gpa_scale_type: "4.0", calendar_token: rotated }]);
  });

  it("serves a live text/calendar feed for valid tokens and 404 for invalid or rotated tokens", async () => {
    const course = makeCourse({
      code: "CSC369H1",
      title: "Operating Systems",
      status: "in_progress",
      items: [makeItem({ name: "Lab 1", dueDate: "2026-10-18", weight: 10 })],
    });
    const task: StudentTask = {
      id: crypto.randomUUID(),
      courseId: course.id,
      title: "Prep for tutorial",
      dueDate: "2026-10-19",
      status: "todo",
      priority: "medium",
      notes: "",
    };
    await saveCourseAction(course);
    await saveTaskAction(task);

    // Another user's course must not leak into user_1's feed.
    authMock.mockResolvedValue({ userId: "user_2" });
    await saveCourseAction(
      makeCourse({
        code: "SEC999",
        status: "in_progress",
        items: [makeItem({ name: "Secret Exam", dueDate: "2026-10-18" })],
      }),
    );

    authMock.mockResolvedValue({ userId: "user_1" });
    const token = await getOrCreateCalendarTokenAction();

    const okRes = await getCalendarFeed(new Request("https://example.com"), {
      params: Promise.resolve({ token }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    const body = await okRes.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("[CSC369H1] Lab 1");
    expect(body).toContain("[CSC369H1] Prep for tutorial");
    expect(body).not.toContain("Secret Exam");

    // Malformed and unknown tokens return 404.
    const badRes = await getCalendarFeed(new Request("https://example.com"), {
      params: Promise.resolve({ token: "not-a-hex-token" }),
    });
    expect(badRes.status).toBe(404);

    const unknownRes = await getCalendarFeed(new Request("https://example.com"), {
      params: Promise.resolve({ token: "a".repeat(48) }),
    });
    expect(unknownRes.status).toBe(404);

    // Old token returns 404 immediately after rotation.
    const nextToken = await rotateCalendarTokenAction();
    const staleRes = await getCalendarFeed(new Request("https://example.com"), {
      params: Promise.resolve({ token }),
    });
    expect(staleRes.status).toBe(404);

    const freshRes = await getCalendarFeed(new Request("https://example.com"), {
      params: Promise.resolve({ token: nextToken }),
    });
    expect(freshRes.status).toBe(200);
  });
});
