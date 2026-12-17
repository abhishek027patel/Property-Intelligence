import { Redirect } from "expo-router";

/** The sign-in redirect (pi-inspector://auth/callback) lands here; the session is already handled by the browser. */
export default function AuthCallback() {
  return <Redirect href="/" />;
}
