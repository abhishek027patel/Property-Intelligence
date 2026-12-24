/**
 * Speech to text by the browser itself. The sound never comes to us: some browsers read it on the device, others send it to
 * their own speech service, so the customer agrees before the first time (this device remembers that, nothing else).
 */
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean;
  onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type RecognitionClass = { new (): Recognition; available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> };

const LANG = "en-IN", AGREED = "studio-voice-agreed";
const recogniser = (): RecognitionClass | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = (): boolean => Boolean(recogniser());

export function voiceAgreed(): boolean {
  try { return localStorage.getItem(AGREED) === "yes"; } catch { return false; }
}
export function agreeToVoice(): void {
  try { localStorage.setItem(AGREED, "yes"); } catch { /* asked again next time */ }
}

/** Whether this browser can read speech without sending it anywhere. */
export async function readsOnDevice(): Promise<boolean> {
  try {
    return (await recogniser()?.available?.({ langs: [LANG], processLocally: true })) === "available";
  } catch {
    return false;
  }
}

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site in your browser's settings, or type your message.",
  "service-not-allowed": "This browser does not allow speech to text here. Please type your message.",
  "audio-capture": "No microphone was found. Please type your message.",
  network: "Speech to text could not be reached. Check your connection, or type your message.",
  "language-not-supported": "This browser cannot read English (India) speech. Please type your message.",
  "no-speech": "Nothing was heard. Tap the microphone to try again.",
};

/** Listens until stopped. onHeard gets everything said so far. */
export function listen(onDevice: boolean, onHeard: (parts: string[]) => void, onEnd: (problem: string | null) => void): { stop: () => void; cancel: () => void } {
  const r = new (recogniser()!)();
  let problem: string | null = null;
  r.lang = LANG;
  r.interimResults = true;
  // Android ends by itself after a pause; asked to go on, it repeats words.
  r.continuous = !/Android/i.test(navigator.userAgent);
  if (onDevice) r.processLocally = true;
  const done = () => { r.onresult = r.onerror = r.onend = null; };
  r.onresult = (e) => onHeard(Array.from(e.results, (x) => x[0]?.transcript ?? ""));
  r.onerror = (e) => { if (e.error !== "aborted") problem = PROBLEMS[e.error] ?? "Speech to text stopped. Try again, or type your message."; };
  r.onend = () => { done(); onEnd(problem); };
  r.start();
  return { stop: () => r.stop(), cancel: () => { done(); r.abort(); } };
}
