'use server';

import { neon } from '@neondatabase/serverless';
import { auth } from '@clerk/nextjs/server';
import type { Course, GradeItem, StudentTask, WorkStatus } from '@/lib/types';
import type { GpaScaleConfig, GpaScaleType, GradeRow, PriorRecord } from '@/lib/gpa-scales';
import {
  CourseSchema,
  GpaScaleSchema,
  IdSchema,
  StudentTaskSchema,
  parseStoredGrading,
} from '@/lib/validation';

const sql = neon(process.env.UNIVERSITY_DATABASE_URL || process.env.DATABASE_URL!, {
  fetchOptions: { cache: 'no-store' },
});

async function requireUserId(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw new Error('Unauthorized');
  return userId;
}

export async function saveGpaScaleAction(
  scaleType: GpaScaleType,
  grades: GradeRow[],
  priorRecord: PriorRecord | null = null,
) {
  const userId = await requireUserId();
  const scale = GpaScaleSchema.parse({ scaleType, grades, priorRecord });
  const priorCredits = scale.priorRecord ? scale.priorRecord.credits : null;
  const priorGpa = scale.priorRecord ? scale.priorRecord.gpa : null;

  await sql`
    INSERT INTO user_settings (user_id, gpa_scale_type, gpa_grades, prior_credits, prior_gpa)
    VALUES (${userId}, ${scale.scaleType}, ${JSON.stringify(scale.grades)}::jsonb, ${priorCredits}, ${priorGpa})
    ON CONFLICT (user_id) DO UPDATE
    SET gpa_scale_type = EXCLUDED.gpa_scale_type,
        gpa_grades = EXCLUDED.gpa_grades,
        prior_credits = EXCLUDED.prior_credits,
        prior_gpa = EXCLUDED.prior_gpa;
  `;
}

export async function fetchGpaScaleAction(): Promise<GpaScaleConfig | null> {
  const { userId } = await auth();
  if (!userId) return null;

  const result = await sql`
    SELECT gpa_scale_type, gpa_grades, prior_credits, prior_gpa
    FROM user_settings
    WHERE user_id = ${userId}
  `;
  if (result.length === 0) return null;

  const row = result[0];
  return {
    scaleType: row.gpa_scale_type as GpaScaleType,
    grades: row.gpa_grades as GradeRow[],
    priorRecord:
      row.prior_credits != null && row.prior_gpa != null
        ? { credits: row.prior_credits as number, gpa: row.prior_gpa as number }
        : null,
  };
}

export async function fetchCoursesAction(): Promise<Course[]> {
  const { userId } = await auth();
  if (!userId) return [];

  // One round trip, one consistent snapshot for both tables.
  const [courses, items] = await sql.transaction(
    [
      sql`SELECT id, title, code, credit_hours, status, term, final_percent, pass_fail, grading
          FROM courses WHERE user_id = ${userId}`,
      sql`SELECT g.id, g.course_id, g.kind, g.name, g.score, g.weight, g.category_id, g.possible,
                 to_char(g.due_date, 'YYYY-MM-DD') AS due_date, g.work_status
          FROM grade_items g
          JOIN courses c ON c.id = g.course_id
          WHERE c.user_id = ${userId}
          ORDER BY g.course_id, g.position`,
    ],
    { readOnly: true },
  );

  const itemsByCourse = new Map<string, GradeItem[]>();
  for (const i of items) {
    const list = itemsByCourse.get(i.course_id) ?? [];
    list.push({
      id: i.id,
      kind: i.kind,
      name: i.name,
      score: i.score,
      weight: i.weight,
      categoryId: i.category_id,
      possible: i.possible,
      dueDate: i.due_date,
      workStatus: (i.work_status ?? (i.score !== null ? 'graded' : 'todo')) as WorkStatus,
    });
    itemsByCourse.set(i.course_id, list);
  }

  return courses.map((c) => ({
    id: c.id,
    title: c.title,
    code: c.code,
    creditHours: c.credit_hours,
    status: c.status,
    term: c.term ?? null,
    finalPercent: c.final_percent,
    passFail: c.pass_fail,
    grading: parseStoredGrading(c.grading),
    items: itemsByCourse.get(c.id) ?? [],
  }));
}

export async function fetchTasksAction(): Promise<StudentTask[]> {
  const { userId } = await auth();
  if (!userId) return [];

  const rows = await sql`
    SELECT id, course_id, title, to_char(due_date, 'YYYY-MM-DD') AS due_date,
           status, priority, notes
    FROM tasks
    WHERE user_id = ${userId}
    ORDER BY position, created_at
  `;

  return rows.map((r) => ({
    id: r.id,
    courseId: r.course_id,
    title: r.title,
    dueDate: r.due_date,
    status: r.status,
    priority: r.priority,
    notes: r.notes,
  }));
}

export async function saveTaskAction(input: StudentTask): Promise<void> {
  const userId = await requireUserId();
  const task = StudentTaskSchema.parse(input);

  if (task.courseId !== null) {
    const owned = await sql`
      SELECT id FROM courses WHERE id = ${task.courseId} AND user_id = ${userId}
    `;
    if (owned.length === 0) throw new Error('Forbidden');
  }

  const upserted = await sql`
    INSERT INTO tasks (id, user_id, course_id, title, due_date, status, priority, notes)
    VALUES (${task.id}, ${userId}, ${task.courseId}, ${task.title},
            ${task.dueDate}, ${task.status}, ${task.priority}, ${task.notes})
    ON CONFLICT (id) DO UPDATE
    SET course_id = EXCLUDED.course_id,
        title = EXCLUDED.title,
        due_date = EXCLUDED.due_date,
        status = EXCLUDED.status,
        priority = EXCLUDED.priority,
        notes = EXCLUDED.notes
    WHERE tasks.user_id = EXCLUDED.user_id
    RETURNING id
  `;

  if (upserted.length === 0) throw new Error('Forbidden');
}

export async function deleteTaskAction(taskId: string): Promise<void> {
  const userId = await requireUserId();
  const id = IdSchema.parse(taskId);

  await sql`DELETE FROM tasks WHERE id = ${id} AND user_id = ${userId}`;
}

/** Everything the app needs on load, in one Server Action round trip. */
export async function loadUserDataAction(): Promise<{
  courses: Course[];
  gpaScale: GpaScaleConfig | null;
  tasks: StudentTask[];
}> {
  const [courses, gpaScale, tasks] = await Promise.all([
    fetchCoursesAction(),
    fetchGpaScaleAction(),
    fetchTasksAction(),
  ]);
  return { courses, gpaScale, tasks };
}

/**
 * Saves a course, its grading setup and its grade items in a single transaction.
 *
 * Every statement is scoped to the signed-in user, so a request carrying another
 * user's course id changes nothing and is rejected. Items are written with one
 * bulk `unnest` insert instead of one round trip per item, numbered in list order.
 */
export async function saveCourseAction(input: Course): Promise<void> {
  const userId = await requireUserId();
  const course = CourseSchema.parse(input);
  const { items } = course;

  const [upserted] = await sql.transaction([
    sql`INSERT INTO courses (id, user_id, title, code, credit_hours, status, term, final_percent,
                             pass_fail, grading)
        VALUES (${course.id}, ${userId}, ${course.title}, ${course.code},
                ${course.creditHours}, ${course.status}, ${course.term}, ${course.finalPercent},
                ${course.passFail}, ${JSON.stringify(course.grading)}::jsonb)
        ON CONFLICT (id) DO UPDATE
        SET title = EXCLUDED.title,
            code = EXCLUDED.code,
            credit_hours = EXCLUDED.credit_hours,
            status = EXCLUDED.status,
            term = EXCLUDED.term,
            final_percent = EXCLUDED.final_percent,
            pass_fail = EXCLUDED.pass_fail,
            grading = EXCLUDED.grading
        WHERE courses.user_id = EXCLUDED.user_id
        RETURNING id`,
    sql`DELETE FROM grade_items g
        USING courses c
        WHERE g.course_id = ${course.id} AND c.id = g.course_id AND c.user_id = ${userId}`,
    sql`INSERT INTO grade_items (id, course_id, kind, name, score, weight,
                                 category_id, possible, due_date, work_status, position)
        SELECT t.id, c.id, t.kind, t.name, t.score, t.weight,
               t.category_id, t.possible, t.due_date, t.work_status, (t.ord - 1)::int
        FROM courses c,
             unnest(${items.map((i) => i.id)}::uuid[],
                    ${items.map((i) => i.kind)}::text[],
                    ${items.map((i) => i.name)}::text[],
                    ${items.map((i) => i.score)}::real[],
                    ${items.map((i) => i.weight)}::real[],
                    ${items.map((i) => i.categoryId)}::uuid[],
                    ${items.map((i) => i.possible)}::real[],
                    ${items.map((i) => i.dueDate)}::date[],
                    ${items.map((i) => i.workStatus)}::text[])
               WITH ORDINALITY AS t(id, kind, name, score, weight,
                                    category_id, possible, due_date, work_status, ord)
        WHERE c.id = ${course.id} AND c.user_id = ${userId}`,
  ]);

  // The upsert's WHERE clause skips rows owned by someone else, so nothing comes back.
  if (upserted.length === 0) throw new Error('Forbidden');
}

export async function deleteCourseAction(courseId: string) {
  const userId = await requireUserId();
  const id = IdSchema.parse(courseId);

  await sql`DELETE FROM courses WHERE id = ${id} AND user_id = ${userId}`;
}
