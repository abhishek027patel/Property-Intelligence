import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-start justify-center gap-6 bg-[var(--bg)] px-6 py-16 text-[var(--soft)]">
      <p className="pi-overline">Error 404</p>
      <h1 className="text-balance text-4xl font-semibold tracking-tight text-white">This property could not be found.</h1>
      <p className="max-w-prose text-pretty leading-relaxed">
        The link may be out of date, or the property may not be in your workspace. Check the ID or return to your
        dashboard.
      </p>
      <Link
        href="/dashboard"
        className="rounded-md border border-[var(--line)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--panel)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue)]"
      >
        Go to dashboard
      </Link>
    </main>
  )
}
