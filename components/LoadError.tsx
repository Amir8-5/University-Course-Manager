"use client";

export function LoadError() {
  return (
    <main className="mx-auto max-w-4xl flex-1 px-4 py-16 text-center sm:px-6">
      <h1 className="text-3xl font-black uppercase text-foreground">Couldn&apos;t load your courses</h1>
      <p className="mt-2 text-muted-foreground">Check your connection and try again.</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-6 border-[3px] border-foreground bg-primary px-5 py-3 font-black uppercase text-primary-foreground transition-all hover:-translate-x-1 hover:-translate-y-1 hover:shadow-[4px_4px_0_0_var(--foreground)]"
      >
        Try again
      </button>
    </main>
  );
}
