import Link from "next/link";
import type { ReactNode } from "react";

/** Primary call-to-action styled as the Figma `.button`, rendered as a link because it navigates. */
export default function ButtonLink({
  href,
  children,
  secondary = false,
}: {
  href: string;
  children: ReactNode;
  secondary?: boolean;
}) {
  return (
    <Link className={`button${secondary ? " button--secondary" : ""}`} href={href}>
      <span>{children}</span>
      {!secondary && <i aria-hidden="true">→</i>}
    </Link>
  );
}
