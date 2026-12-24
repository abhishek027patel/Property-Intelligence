"use client";

import type { FormEvent, ReactNode, Ref } from "react";
import { useVoice } from "./voice";

type Props = {
  value: string; onChange: (v: string) => void; onSubmit: (e: FormEvent) => void; busy: boolean; label: string; placeholder: string; button: string;
  maxLength: number; big?: boolean; ref?: Ref<HTMLTextAreaElement>;
  /** Lets a photo be added; the page keeps it. */
  onPhoto?: (file: File) => void;
  /** The photo that was added, shown above the text. With one, a message may be empty. */
  photo?: ReactNode;
};

/** The message box on both screens. Enter sends, Shift+Enter makes a new line; not while an input method is composing. */
export default function Composer({ value, onChange, onSubmit, busy, label, placeholder, button, maxLength, big = false, ref, onPhoto, photo }: Props) {
  const voice = useVoice(value, onChange, maxLength);
  return (
    <form className={big ? "st-composer big" : "st-composer"} onSubmit={(e) => { voice.cancel(); onSubmit(e); }}>
      {photo}
      {voice.panel}
      {onPhoto && (
        <label className="st-attach">
          <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPhoto(f); }} />
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9.5" r="1.7" /><path d="m4 17 5-4.5 3.5 3L16 12l4.5 4" /></svg>
          <span className="sr-only">Add a photo</span>
        </label>
      )}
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
      <div className="st-send">
        {voice.button}
        <button type="submit" className="st-button" disabled={busy || (!value.trim() && !photo)}>{button}</button>
      </div>
    </form>
  );
}
