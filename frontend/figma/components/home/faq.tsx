"use client";

import { useState } from "react";
import { faqs } from "@/lib/content/home";

export default function Faq() {
  const [open, setOpen] = useState(0);

  return (
    <div>
      {faqs.map(({ q, a }, index) => {
        const isOpen = open === index;
        const panelId = `faq-panel-${index}`;
        return (
          <article className={isOpen ? "open" : ""} key={q}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpen(isOpen ? -1 : index)}
            >
              <span>0{index + 1}</span>
              <strong>{q}</strong>
              <i aria-hidden="true">{isOpen ? "−" : "+"}</i>
            </button>
            <p id={panelId} hidden={!isOpen}>
              {a}
            </p>
          </article>
        );
      })}
    </div>
  );
}
