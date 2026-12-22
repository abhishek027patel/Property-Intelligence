/** Health check for the platform; says nothing about whether the Studio is open. */
export const dynamic = "force-dynamic";
export const GET = () => new Response("ok", { headers: { "cache-control": "no-store" } });
