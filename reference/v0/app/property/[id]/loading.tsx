import { Skeleton } from '@/components/motion/skeleton'

export default function PropertyLoading() {
  return (
    <main className="pi-shell motion-skeleton-page" role="status">
      <span className="sr-only">Loading property workspace</span>
      <div className="motion-skeleton-topbar">
        <Skeleton className="motion-sk-brand" />
        <Skeleton className="motion-sk-crumb" />
      </div>
      <div className="motion-skeleton-layout">
        <aside className="motion-skeleton-side">
          <Skeleton className="motion-sk-line short" />
          <Skeleton className="motion-sk-title" />
          <Skeleton className="motion-sk-line" />
          <Skeleton className="motion-sk-nav" />
          <Skeleton className="motion-sk-nav" />
          <Skeleton className="motion-sk-nav" />
        </aside>
        <section className="motion-skeleton-content">
          <Skeleton className="motion-sk-title wide" />
          <div className="motion-sk-grid">
            <Skeleton className="motion-sk-card" />
            <Skeleton className="motion-sk-card" />
          </div>
          <Skeleton className="motion-sk-card tall" />
        </section>
      </div>
    </main>
  )
}
