"use client";

import type { FormEvent, Ref } from "react";

type Props = {
  value: string; onChange: (v: string) => void; onSubmit: (e: FormEvent) => void; busy: boolean; label: string; placeholder: string; button: string;
  maxLength: number; big?: boolean; ref?: Ref<HTMLTextAreaElement>;
};

/** The message box on both screens. Enter sends, Shift+Enter makes a new line; not while an input method is composing. */
export default function Composer({ value, onChange, onSubmit, busy, label, placeholder, button, maxLength, big = false, ref }: Props) {
  return (
    <form className={big ? "st-composer big" : "st-composer"} onSubmit={onSubmit}>
      <textarea
        ref={ref} aria-label={label} placeholder={placeholder} value={value} rows={big ? 3 : 2} maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <button type="submit" className="st-button" disabled={busy || !value.trim()}>{button}</button>
    </form>
  );
}
