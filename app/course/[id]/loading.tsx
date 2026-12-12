export default function CourseLoading() {
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6"
      aria-busy="true"
      aria-label="Loading course details"
    >
      <div className="win-window animate-pulse">
        <div className="win-titlebar">
          <span className="text-xs font-mono">COURSE_DETAIL.EXE — LOADING...</span>
          <div className="flex gap-1" aria-hidden="true">
            <span className="win-ctrl-btn">_</span>
            <span className="win-ctrl-btn">□</span>
            <span className="win-ctrl-btn">×</span>
          </div>
        </div>

        <div className="p-5 space-y-6">
          <div className="win-panel flex items-center justify-between p-3">
            <div className="h-8 w-32 bg-muted" />
            <div className="flex gap-2">
              <div className="h-8 w-28 bg-muted" />
              <div className="h-8 w-32 bg-muted" />
            </div>
          </div>

          <div className="win-well p-5 space-y-4">
            <div className="h-10 w-2/3 bg-muted" />
            <div className="grid grid-cols-2 gap-4">
              <div className="h-10 bg-muted" />
              <div className="h-10 bg-muted" />
            </div>
          </div>

          <div className="win-well h-56 bg-muted/30" />
          <div className="win-well h-28 bg-muted/40" />
        </div>
      </div>
    </main>
  );
}
