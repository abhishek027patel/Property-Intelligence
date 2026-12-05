import Link from "next/link";

export default function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Property Intelligence home">
      <span aria-hidden="true">PI</span>
      <strong>
        PROPERTY
        <br />
        INTELLIGENCE
      </strong>
    </Link>
  );
}
