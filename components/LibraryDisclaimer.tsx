const REPO_ISSUES_URL =
  "https://github.com/Amir8-5/University-Course-Manager/issues/new";

type Props = {
  /** Optional course label (e.g. "CSC384 (uoft)") to pre-fill the removal request title. */
  courseLabel?: string;
};

export function LibraryDisclaimer({ courseLabel }: Props) {
  const title = courseLabel
    ? `Library removal request: ${courseLabel}`
    : "Library removal request";
  const href = `${REPO_ISSUES_URL}?title=${encodeURIComponent(title)}`;

  return (
    <p className="pt-3 border-t border-[var(--win-shadow)] text-[11px] text-muted-foreground leading-relaxed">
      Course Manager is an independent project and is not affiliated with or endorsed by any listed
      university. Grading schemes are community-shared and may be outdated—always verify against
      your official syllabus.{" "}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="underline hover:text-foreground"
      >
        Request removal
      </a>
      .
    </p>
  );
}
