/** Decorative architectural illustration from the Figma homepage. Purely visual; hidden from screen readers. */
export default function PropertyModel({ active }: { active: boolean }) {
  return (
    <div className={`property-model${active ? " is-scanning" : ""}`} aria-hidden="true">
      <div className="model-grid" />
      <div className="model-meta">
        <span>PROPERTY / INTAKE</span>
        <span>{active ? "SOURCE DETECTED" : "AWAITING SOURCE"}</span>
      </div>
      <div className="model-building">
        <div className="model-tower model-tower--rear">
          {Array.from({ length: 5 }, (_, index) => (
            <i key={index} />
          ))}
        </div>
        <div className="model-tower model-tower--front">
          {Array.from({ length: 7 }, (_, index) => (
            <i key={index} />
          ))}
        </div>
        <span className="model-target" />
        <span className="dimension dimension--h">PROPERTY WIDTH / UNKNOWN</span>
        <span className="dimension dimension--v">LEVEL DATA / PENDING</span>
      </div>
      <div className="scan-line" />
      <div className="model-status">
        <i />
        <span>{active ? "Ready to establish identity" : "Bring any property into focus"}</span>
      </div>
    </div>
  );
}
