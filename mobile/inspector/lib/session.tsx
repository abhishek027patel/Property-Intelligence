import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Linking, View, Text } from "react-native";
import { useAuth } from "./auth";
import { useCall } from "./api";
import type { ApiError } from "./api-core";
import { checkInBody, fetchAppConfig, type AppConfig } from "./device";
import { color, space, type } from "./theme";
import { Banner, Button, Loading } from "@/components/ui";
import { SignIn } from "@/components/sign-in";

export type Me = { id: string; name: string; roles: string[]; permissions: string[] };

const MeContext = createContext<Me | null>(null);
/** The signed-in staff member; null in sample mode. */
export const useMe = () => useContext(MeContext);

function UpdateRequired({ app }: { app: AppConfig }) {
  return (
    <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.lg, justifyContent: "center", gap: space.md }}>
      <Text style={type.title}>Update the app</Text>
      <Text style={type.body}>This version is no longer supported. Version {app.minimumVersion} or later is needed to keep your inspections safe and in sync.</Text>
      {app.updateUrl ? <Button label="Open the store" onPress={() => void Linking.openURL(app.updateUrl ?? "")} /> : <Text style={type.small}>Ask operations for the new version.</Text>}
    </View>
  );
}

/**
 * Everything that has to be right before the jobs screen: a supported app version, a signed-in inspector, and this
 * phone checked in (SSOT 141.5 #5, #8). A phone removed from the account is signed out here.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const call = useCall();
  const [app, setApp] = useState<AppConfig | null | "checking">("checking");
  const [me, setMe] = useState<Me | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void fetchAppConfig().then(setApp);
  }, []);

  useEffect(() => {
    if (auth.status !== "signed-in") {
      setMe(null);
      return;
    }
    let live = true;
    (async () => {
      try {
        const who = await call<Me>("/v1/me");
        if (!who.permissions.includes("inspector_app.use")) {
          await auth.signOut("This account is not an inspector account. Ask operations to add the inspector role.");
          return;
        }
        await call("/v1/me/devices", { method: "POST", body: await checkInBody() });
        if (live) {
          setMe(who);
          setProblem(null);
        }
      } catch (e) {
        const err = e as ApiError;
        if (err.code === "device-removed") await auth.signOut("This phone was removed from your account. Sign in again to use it.");
        else if (live) setProblem(err.message);
      }
    })();
    return () => {
      live = false;
    };
  }, [auth, call]);

  if (app === "checking" || auth.status === "loading") return <Loading label="Starting…" />;
  if (app?.update === "REQUIRED") return <UpdateRequired app={app} />;
  if (auth.status === "signed-out") return <SignIn />;
  if (auth.status === "signed-in" && !me) {
    return problem ? (
      <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.lg, justifyContent: "center", gap: space.md }}>
        <Banner tone="bad">{problem}</Banner>
        <Button label="Sign out" kind="ghost" onPress={() => void auth.signOut()} />
      </View>
    ) : (
      <Loading label="Checking your account…" />
    );
  }
  return (
    <MeContext.Provider value={me}>
      {app?.update === "AVAILABLE" && (
        <View style={{ backgroundColor: color.raised, paddingHorizontal: space.md, paddingVertical: space.sm }}>
          <Text style={type.small} onPress={() => app.updateUrl && void Linking.openURL(app.updateUrl)} accessibilityRole="link">
            Version {app.latestVersion} is available. Tap to update.
          </Text>
        </View>
      )}
      {children}
    </MeContext.Provider>
  );
}
