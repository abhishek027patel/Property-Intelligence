import Link from "next/link";

/** Shown on screens that only work against the API (no sample-data version). */
export default function NeedsApi({ title }: { title: string }) {
  return (
    <main className="ops-page">
      <h1>{title}</h1>
      <p className="ops-muted">This screen works with the API. Set NEXT_PUBLIC_API_URL (see README) to use it.</p>
      <Link href="/">← Dashboard</Link>
    </main>
  );
}
