import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { CourseDetail } from "@/components/CourseDetail";
import { isGuest } from "@/lib/guest";

type PageProps = { params: Promise<{ id: string }> };

export default async function CoursePage({ params }: PageProps) {
  const { id } = await params;
  const { userId } = await auth();
  if (!userId && !(await isGuest())) redirect("/");
  return <CourseDetail courseId={id} />;
}
