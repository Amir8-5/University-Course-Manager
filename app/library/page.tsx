import type { Metadata } from "next";
import { isLongEnough } from "@/lib/library/code";
import { searchLibrary } from "@/lib/library/store";
import { DEFAULT_UNIVERSITY_ID, isUniversityId } from "@/lib/universities";
import { LibrarySearchClient } from "@/components/LibrarySearchClient";

export const metadata: Metadata = {
  title: "Shared Grading-Scheme Library — Course Manager",
  description:
    "Search anonymous, student-shared grading schemes by university and course code. Copy a syllabus breakdown into Course Manager without uploading a file.",
};

type PageProps = {
  searchParams: Promise<{ u?: string | string[]; q?: string | string[] }>;
};

export default async function LibraryPage({ searchParams }: PageProps) {
  // A parameter given twice (?q=a&q=b) arrives as a list; take the first.
  const sp = await searchParams;
  const u = [sp.u].flat()[0];
  const university = u && isUniversityId(u) ? u : DEFAULT_UNIVERSITY_ID;
  const query = ([sp.q].flat()[0] ?? "").trim().slice(0, 60);

  let initialResults: Awaited<ReturnType<typeof searchLibrary>>["entries"] = [];
  let initialHasMore = false;

  if (isLongEnough(query)) {
    try {
      const res = await searchLibrary({ university, query, page: 1 });
      initialResults = res.entries;
      initialHasMore = res.hasMore;
    } catch {
      initialResults = [];
      initialHasMore = false;
    }
  }

  return (
    <LibrarySearchClient
      initialUniversity={university}
      initialQuery={query}
      initialResults={initialResults}
      initialHasMore={initialHasMore}
    />
  );
}
