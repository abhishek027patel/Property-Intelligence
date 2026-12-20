/**
 * iOS universal links (SSOT 141.4): property links open in the customer app; shared Passport links stay in the
 * browser (their recipient may not be the owner). 404 until APPLE_TEAM_ID is set.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const team = process.env.APPLE_TEAM_ID?.trim();
  if (!team || !/^[A-Z0-9]{10}$/.test(team)) return new Response("Not configured", { status: 404 });
  const appID = `${team}.${process.env.IOS_BUNDLE_ID?.trim() || "com.propertyintelligence.app"}`;
  const body = {
    applinks: {
      details: [
        {
          appIDs: [appID],
          components: [
            { "/": "/shared/*", exclude: true, comment: "Shared Passport links open in the browser" },
            { "/": "/properties/*" },
            { "/": "/account" },
          ],
        },
      ],
    },
  };
  return Response.json(body, { headers: { "cache-control": "public, max-age=3600" } });
}
