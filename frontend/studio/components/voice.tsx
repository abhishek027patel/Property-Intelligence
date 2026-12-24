"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { withSpoken } from "@pi/domain/design-speech";
import { agreeToVoice, canListen, listen, readsOnDevice, voiceAgreed } from "@/lib/voice";

const never = () => () => undefined;

/**
 * A microphone for the message box: words appear while you speak, and nothing is sent until you press the button.
 * Typing, sending, Escape or leaving the page ends it. Browsers without speech to text do not show it.
 */
export function useVoice(value: string, onChange: (v: string) => void, maxLength: number): { button: ReactNode; panel: ReactNode; cancel: () => void } {
  const able = useSyncExternalStore(never, canListen, () => false);
  const [state, setState] = useState<"off" | "ask" | "on">("off");
  const [problem, setProblem] = useState<string | null>(null);
  const [local, setLocal] = useState(false);
  const live = useRef<{ stop: () => void; cancel: () => void } | null>(null), written = useRef(new Set<string>()), mic = useRef<HTMLButtonElement>(null);

  const cancel = useCallback(() => {
    live.current?.cancel();
    live.current = null;
    setState("off");
  }, []);
  // Someone typed or picked an example: the box is theirs again. (Two results can arrive before the page shows the first.)
  useEffect(() => {
    if (live.current && !written.current.has(value)) cancel();
  }, [value, cancel]);
  useEffect(() => () => live.current?.cancel(), []);
  useEffect(() => {
    if (state !== "on") return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") live.current?.stop(); };
    const away = () => { if (document.hidden) cancel(); };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", away);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", away);
    };
  }, [state, cancel]);

  function start(onDevice: boolean) {
    const before = value;
    written.current = new Set([before]);
    setLocal(onDevice);
    setProblem(null);
    try {
      live.current = listen(onDevice, (parts) => {
        const text = withSpoken(before, parts, maxLength);
        written.current.add(text);
        onChange(text);
      }, (p) => {
        live.current = null;
        setProblem(p);
        setState("off");
      });
      setState("on");
    } catch {
      setProblem("The microphone could not start. Please type your message.");
      setState("off");
    }
  }
  async function press() {
    if (state === "on") return live.current?.stop();
    if (state === "ask") return setState("off");
    setProblem(null);
    const onDevice = await readsOnDevice();
    if (live.current) return;
    if (onDevice || voiceAgreed()) start(onDevice);
    else setState("ask");
  }

  if (!able) return { button: null, panel: null, cancel };
  const on = state === "on";
  return {
    cancel,
    button: (
      <button ref={mic} type="button" className="st-attach st-mic" aria-pressed={on} aria-label={on ? "Stop listening" : "Speak your message"} onClick={() => void press()}>
        {on ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" /></svg>
          : <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></svg>}
      </button>
    ),
    panel: (
      <>
        {state === "ask" && (
          <div className="st-voice" role="group" aria-label="Speak your message">
            <p>Your browser turns speech into text. It may send the sound to its own speech service, for example Google’s in Chrome. We never receive or keep the sound, only the text you send. Please leave out names, phone numbers and addresses.</p>
            <div className="st-chips">
              <button type="button" className="st-button" onClick={() => { agreeToVoice(); mic.current?.focus(); start(false); }}>I agree, start listening</button>
              <button type="button" className="st-link" onClick={() => { setState("off"); mic.current?.focus(); }}>Not now</button>
            </div>
          </div>
        )}
        <p className={on || problem ? "st-voice" : "sr-only"} role="status">
          {on ? <><span className="st-live" aria-hidden="true" />Listening{local ? " on this device" : ""}. Speak in English. Check the text before you send it.</> : problem}
        </p>
      </>
    ),
  };
}
