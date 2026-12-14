import { Monitor } from "lucide-react";
import { startGuestAction } from "@/app/actions/guest";
import { LandingSamples } from "./LandingSamples";
import { SignInModalButton } from "./SignInModalButton";
import { WinDecorativeControls } from "./WinChrome";

const FEATURES = [
  "Grading the way your syllabus says it: weighted categories, dropped lowest scores, weights by rank, alternative weightings and final-exam minimums.",
  "\"What do I need?\" for every letter grade, on the remaining work and on the final.",
  "Import a course's grading from its syllabus PDF or text.",
  "GPA on a 4.0 or 9.0 scale, and due dates you can add to your calendar.",
];

/** What a signed-out visitor sees at /. */
export function Landing() {
  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <section className="win-window" aria-labelledby="landing-heading">
        <div className="win-titlebar">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4" aria-hidden="true" />
            <span className="font-mono text-xs sm:text-sm">WELCOME.EXE — COURSE MANAGER</span>
          </div>
          <WinDecorativeControls />
        </div>
        <div className="space-y-5 p-5 sm:p-8">
          <h1 id="landing-heading" className="text-2xl font-black uppercase tracking-tight sm:text-3xl">
            Know your grade, and what you need on the final.
          </h1>
          <ul className="list-disc space-y-1.5 pl-5 text-sm sm:text-base">
            {FEATURES.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <form action={startGuestAction}>
              <button type="submit" className="win-btn win-btn-primary">
                Try without an account
              </button>
            </form>
            <SignInModalButton />
          </div>
          <p className="text-xs text-muted-foreground">
            Without an account, your courses are kept in this browser only. With an account, they&apos;re saved to it
            and follow you to any device. If you start without one, you can move this browser&apos;s courses into an
            account when you sign in. Importing from a syllabus needs an account.
          </p>
        </div>
      </section>

      <LandingSamples />
    </main>
  );
}
