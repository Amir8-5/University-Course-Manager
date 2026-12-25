import { neon } from "@neondatabase/serverless";
import { NextResponse } from "next/server";
import { buildIcsCalendar } from "@/lib/calendar-ics";
import type { Course, GradeItem, StudentTask, WorkStatus } from "@/lib/types";
import { parseStoredGrading } from "@/lib/validation";

const TOKEN_RE = /^[a-f0-9]{32,64}$/;

const sql = neon(process.env.UNIVERSITY_DATABASE_URL || process.env.DATABASE_URL!, {
  fetchOptions: { cache: "no-store" },
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!TOKEN_RE.test(token)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const settings = await sql`
    SELECT user_id
    FROM user_settings
    WHERE calendar_token = ${token}
  `;
  if (settings.length === 0) {
    return new NextResponse("Not found", { status: 404 });
  }
  const userId = settings[0].user_id as string;

  const [courseRows, itemRows, taskRows] = await sql.transaction(
    [
      sql`SELECT id, title, code, credit_hours, status, term, final_percent, pass_fail, grading
          FROM courses
          WHERE user_id = ${userId}`,
      sql`SELECT g.id, g.course_id, g.kind, g.name, g.score, g.weight, g.category_id, g.possible,
                 to_char(g.due_date, 'YYYY-MM-DD') AS due_date, g.work_status
          FROM grade_items g
          JOIN courses c ON c.id = g.course_id
          WHERE c.user_id = ${userId}
          ORDER BY g.course_id, g.position`,
      sql`SELECT id, course_id, title, to_char(due_date, 'YYYY-MM-DD') AS due_date,
                 status, priority, notes
          FROM tasks
          WHERE user_id = ${userId}
          ORDER BY position, created_at`,
    ],
    { readOnly: true },
  );

  const itemsByCourse = new Map<string, GradeItem[]>();
  for (const i of itemRows) {
    const list = itemsByCourse.get(i.course_id as string) ?? [];
    list.push({
      id: i.id as string,
      kind: i.kind as GradeItem["kind"],
      name: i.name as string,
      score: i.score as number | null,
      weight: i.weight as number,
      categoryId: i.category_id as string | null,
      possible: i.possible as number | null,
      dueDate: i.due_date as string | null,
      workStatus: (i.work_status ?? (i.score !== null ? "graded" : "todo")) as WorkStatus,
    });
    itemsByCourse.set(i.course_id as string, list);
  }

  const courses: Course[] = courseRows.map((c) => ({
    id: c.id as string,
    title: c.title as string,
    code: c.code as string,
    creditHours: c.credit_hours as number,
    status: c.status as Course["status"],
    term: (c.term as string | null) ?? null,
    finalPercent: c.final_percent as number | null,
    passFail: c.pass_fail as boolean,
    grading: parseStoredGrading(c.grading),
    items: itemsByCourse.get(c.id as string) ?? [],
  }));

  const tasks: StudentTask[] = taskRows.map((r) => ({
    id: r.id as string,
    courseId: r.course_id as string | null,
    title: r.title as string,
    dueDate: r.due_date as string | null,
    status: r.status as StudentTask["status"],
    priority: r.priority as StudentTask["priority"],
    notes: r.notes as string,
  }));

  const ics = buildIcsCalendar(courses, tasks);

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="course-manager.ics"',
      "Cache-Control": "private, no-cache, max-age=0",
    },
  });
}
