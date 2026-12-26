/**
 * Where a browser's sign-in is kept when it is not in the cookie itself (ADR-007). Every value is encrypted before it
 * comes here, every key expires by itself, and a call that cannot be answered throws: "away" is never "signed out".
 */
export interface SessionStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  /** Only while the session is still there, so a refresh cannot bring back one that was signed out. False = it is gone. */
  replace(key: string, value: string, ttlMs: number): Promise<boolean>;
  delete(key: string): Promise<void>;
  /** For one holder at a time across every copy of an app. */
  lock(key: string, holder: string, ttlMs: number): Promise<boolean>;
  unlock(key: string, holder: string): Promise<void>;
}
