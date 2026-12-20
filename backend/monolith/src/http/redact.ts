/** Replaces a shared Passport link's secret in a path before it is logged or traced. */
export const redactSharePath = (path: string) => path.replace(/^(\/v1\/shared\/passport\/)[^/?#]+/, "$1:token");
