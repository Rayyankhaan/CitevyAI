export default function DashboardLoading() {
  return (
    <div className="min-h-screen flex bg-[#080b16] text-[#f5f7ff] antialiased">
      <aside className="hidden lg:flex w-[224px] shrink-0 border-r border-[rgba(148,163,184,0.14)] bg-[#101629] p-4 flex-col gap-4">
        <div className="h-8 w-32 rounded-lg bg-[rgba(148,163,184,0.12)] animate-pulse" />
        <div className="h-12 w-full rounded-lg bg-[rgba(148,163,184,0.08)] animate-pulse" />
        <div className="flex flex-col gap-2 mt-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-8 w-full rounded-md bg-[rgba(148,163,184,0.08)] animate-pulse"
            />
          ))}
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[58px] px-5 border-b border-[rgba(148,163,184,0.14)] flex items-center justify-between">
          <div className="h-7 w-48 rounded-lg bg-[rgba(148,163,184,0.1)] animate-pulse" />
          <div className="h-8 w-36 rounded-lg bg-[rgba(148,163,184,0.1)] animate-pulse" />
        </header>

        <main className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-7 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div className="h-4 w-36 rounded bg-[rgba(148,163,184,0.1)] animate-pulse" />
            <div className="h-7 w-72 rounded bg-[rgba(148,163,184,0.14)] animate-pulse" />
            <div className="h-4 w-96 max-w-full rounded bg-[rgba(148,163,184,0.08)] animate-pulse" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 mt-2">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#101629] animate-pulse"
              />
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="h-64 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#101629] animate-pulse" />
            <div className="h-64 rounded-xl border border-[rgba(148,163,184,0.14)] bg-[#101629] animate-pulse" />
          </div>
        </main>
      </div>
    </div>
  );
}
