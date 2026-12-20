import type { ConfigContext, ExpoConfig } from "expo/config";
import { APP_LINK_PATH_PREFIXES, hostOf } from "./lib/links-core";

/**
 * Adds app links when the website address is known at build time (EXPO_PUBLIC_WEBSITE_URL, https only): links to
 * a property on the website open in the app. The website proves the link with /.well-known files, which it serves
 * once ANDROID_CERT_SHA256 / APPLE_TEAM_ID are set there.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const host = hostOf(process.env.EXPO_PUBLIC_WEBSITE_URL);
  const base = config as ExpoConfig;
  if (!host) return base;
  return {
    ...base,
    ios: { ...base.ios, associatedDomains: [`applinks:${host}`] },
    android: {
      ...base.android,
      intentFilters: [
        {
          action: "VIEW",
          autoVerify: true,
          data: APP_LINK_PATH_PREFIXES.map((pathPrefix) => ({ scheme: "https", host, pathPrefix })),
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },
  };
};
