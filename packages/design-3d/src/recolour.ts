/**
 * The cloth's own folds and weave in another colour: each dot keeps how light it is compared with the usual dot, so the
 * usual dot becomes exactly the colour asked for. The middle value is used, not the average: pictures of models have
 * black areas that no part uses. No three.js, so it can be tested.
 */
export function recolour(px: Uint8ClampedArray, to: [number, number, number]) {
  const light = (i: number) => 0.3 * px[i]! + 0.59 * px[i + 1]! + 0.11 * px[i + 2]!, count = new Uint32Array(256);
  let all = 0;
  for (let i = 0; i < px.length; i += 4) { const l = Math.round(light(i)); if (l > 8) { count[l]!++; all++; } }
  let usual = 0;
  for (let seen = 0; usual < 255 && (seen += count[usual]!) < all / 2; ) usual++;
  usual = Math.max(1, usual);
  for (let i = 0; i < px.length; i += 4) { const k = light(i) / usual; px[i] = to[0] * k; px[i + 1] = to[1] * k; px[i + 2] = to[2] * k; }
}
