export default function SectionTitle({ index, title, note }: { index: string; title: string; note?: string }) {
  return (
    <div className="report-section-title">
      <div>
        <span>{index}</span>
        <h2>{title}</h2>
      </div>
      {note && <p>{note}</p>}
    </div>
  );
}
