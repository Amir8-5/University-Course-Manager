import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BookOpen } from "lucide-react";
import { codePrefix } from "@/lib/library/code";
import { getPublishedByPrefix } from "@/lib/library/store";
import { formatSchemeTerm } from "@/lib/library/types";
import { getUniversity, isUniversityId } from "@/lib/universities";
import { defaultCategoryWeight } from "@/lib/grading/engine";
import { SyllabusImportPreview } from "@/components/SyllabusImportPreview";
import { CopySchemeButton } from "@/components/CopySchemeButton";
import { LibraryDisclaimer } from "@/components/LibraryDisclaimer";
import { LibraryEntryCard } from "@/components/LibraryEntryCard";
import { WinDecorativeControls } from "@/components/WinChrome";

type PageProps = {
  params: Promise<{ university: string; prefix: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { university: uniRaw, prefix: prefixRaw } = await params;
  if (!isUniversityId(uniRaw)) return {};
  const uni = getUniversity(uniRaw);
  const canonicalPrefix = codePrefix(prefixRaw, uniRaw);
  const entries = await getPublishedByPrefix(uniRaw, canonicalPrefix).catch(() => []);
  if (entries.length === 0) return {};

  const best = entries[0];
  const parts = best.scheme.categories.slice(0, 4).map(
    (c) => `${c.name} ${Number(defaultCategoryWeight(c).toFixed(1))}%`,
  );
  const description =
    parts.length > 0
      ? `${best.title}: ${parts.join(", ")}. Shared anonymously on Course Manager.`
      : `${best.title} grading scheme shared anonymously on Course Manager.`;

  return {
    title: `${canonicalPrefix} grading scheme, ${uni.name}`,
    description,
  };
}

export default async function CourseLibraryPage({ params }: PageProps) {
  const { university: uniRaw, prefix: prefixRaw } = await params;
  if (!isUniversityId(uniRaw)) notFound();

  const canonicalPrefix = codePrefix(prefixRaw, uniRaw);
  if (!canonicalPrefix) notFound();

  const canonicalSlug = canonicalPrefix.toLowerCase();
  if (prefixRaw !== canonicalSlug) {
    redirect(`/library/${uniRaw}/${canonicalSlug}`);
  }

  const entries = await getPublishedByPrefix(uniRaw, canonicalPrefix);
  if (entries.length === 0) notFound();

  const uni = getUniversity(uniRaw);
  const best = entries[0];

  return (
    <main id="main-content" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      <div className="win-window">
        <div className="win-titlebar">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <h1 className="font-mono text-xs sm:text-sm">
              {canonicalPrefix} — {uni.shortName.toUpperCase()} GRADING SCHEME
            </h1>
          </div>
          <WinDecorativeControls />
        </div>

        <div className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href={`/library?u=${uniRaw}&q=${canonicalPrefix}`} className="win-btn text-xs">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to library
            </Link>
            <CopySchemeButton entry={best} label={`Use ${best.courseCode} (${formatSchemeTerm(best.term)})`} />
          </div>

          <div>
            <h2 className="text-xl font-black text-foreground">
              {canonicalPrefix} — {best.title}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {uni.name} · {entries.length} shared grading scheme{entries.length === 1 ? "" : "s"}
            </p>
          </div>

          <SyllabusImportPreview preview={best.scheme} truncated={false} />

          <section className="space-y-3 pt-2 border-t border-[var(--win-shadow)]">
            <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
              All shared versions
            </h3>
            {entries.map((entry) => (
              <LibraryEntryCard
                key={entry.id}
                entry={entry}
                actions={<CopySchemeButton entry={entry} label="Use this grading" primary={entry.id === best.id} />}
              />
            ))}
          </section>

          <LibraryDisclaimer courseLabel={`${canonicalPrefix} (${uniRaw})`} />
        </div>
      </div>
    </main>
  );
}
