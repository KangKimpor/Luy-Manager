import { SkeletonReveal } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <SkeletonReveal>
      <div className="mx-auto max-w-4xl space-y-5" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading overall report...</span>
        <div className="space-y-5" aria-hidden="true">
          <div className="flex items-center justify-between gap-3">
            <div className="skeleton h-5 w-24 rounded" />
            <div className="skeleton rounded-pill h-9 w-28" />
          </div>

          <div className="stat-group">
            {[0, 1, 2].map((cell) => (
              <div key={cell} className="stat-cell">
                <div className="skeleton h-3.5 w-14 rounded" />
                <div className="skeleton mt-1.5 h-5 w-20 rounded" />
              </div>
            ))}
          </div>

          <section className="sec-wrap">
            <div className="sec-head">
              <div className="skeleton h-5 w-24 rounded" />
              <div className="skeleton h-3.5 w-28 rounded" />
            </div>
            <div className="proto-card space-y-3">
              <div className="space-y-1.5">
                <div className="skeleton h-3.5 w-24 rounded" />
                <div className="skeleton h-7 w-36 rounded" />
              </div>
              <div className="skeleton h-52 w-full rounded-xl" />
            </div>
          </section>

          <section className="sec-wrap">
            <div className="sec-head">
              <div className="skeleton h-5 w-32 rounded" />
              <div className="skeleton h-3.5 w-14 rounded" />
            </div>
            <div className="group-card divide-hairline divide-y">
              {[0, 1, 2, 3, 4, 5].map((row) => (
                <div key={row} className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="skeleton h-4 w-28 rounded" />
                  <div className="skeleton h-4 w-20 rounded" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </SkeletonReveal>
  );
}
