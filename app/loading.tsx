export default function Loading() {
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6"
      aria-busy="true"
      aria-label="Loading dashboard"
    >
      <div className="win-window animate-pulse">
        <div className="win-titlebar">
          <span className="text-xs font-mono">COURSE_MANAGER.EXE — LOADING...</span>
          <div className="flex gap-1" aria-hidden="true">
            <span className="win-ctrl-btn">_</span>
            <span className="win-ctrl-btn">□</span>
            <span className="win-ctrl-btn">×</span>
          </div>
        </div>

        <div className="p-5 space-y-6">
          {/* Toolbar skeleton */}
          <div className="win-panel flex items-center justify-between p-3">
            <div className="h-6 w-36 bg-muted" />
            <div className="flex gap-2">
              <div className="h-9 w-28 bg-muted" />
              <div className="h-9 w-28 bg-muted" />
            </div>
          </div>

          {/* Overview well skeleton */}
          <div className="grid gap-5 md:grid-cols-[auto_1fr]">
            <div className="win-well flex h-[250px] w-full items-center justify-center p-6 md:w-[280px]">
              <div className="h-40 w-40 rounded-full border-8 border-muted" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="win-well h-28 bg-muted/40" />
              <div className="win-well h-28 bg-muted/40" />
              <div className="win-well h-28 bg-muted/40" />
              <div className="win-well h-28 bg-muted/40" />
            </div>
          </div>

          {/* Course cards skeleton */}
          <div className="space-y-4">
            <div className="h-5 w-32 bg-muted" />
            <ul className="grid gap-4 sm:grid-cols-2">
              <li className="win-window-sm h-40 bg-muted/30" />
              <li className="win-window-sm h-40 bg-muted/30" />
            </ul>
          </div>
        </div>

        <div className="win-statusbar">
          <span className="win-status-pane">LOADING WORKSPACE...</span>
          <span className="win-status-pane">PLEASE WAIT</span>
        </div>
      </div>
    </main>
  );
}
