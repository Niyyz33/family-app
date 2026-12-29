// How the cars leave and come home. Each one is a clean cut-out seen from many angles, steered along a real path over the 3D block:
// indicate first, pull into the left lane, drive off. Units are metres, the front of the block is +z, and the near lane runs towards +x.
const RAD = Math.PI / 180, EYE = [-27, 27, 41], LOOK = [1.45, 1.2, 1.7], FOV = 28.8, W = 2000, H = 1700;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map(v => v / l); };
const F = unit(sub(LOOK, EYE)), R = unit(cross(F, [0, 1, 0])), U = cross(R, F), K = H / 2 / Math.tan(FOV / 2 * RAD);
export const spot = (x, y, z) => { const v = sub([x, y, z], EYE), d = dot(v, F); return [W / 2 + dot(v, R) / d * K, H / 2 - dot(v, U) / d * K, d]; }; // where a point lands in the picture, and how far away it is
const azim = (x, z) => Math.atan2(EYE[0] - x, EYE[2] - z);
const LANE = 12.2, GO = 12.5, FROM = -12;
// x, z and yaw when parked; first and last picture, degrees between them; picture size; pictures per row; rear axle behind the middle, half length, half width
export const CARS = {
  mini: { x: -5.75, z: 4.3, yaw: 0, k: [-1, 28], cell: [430, 340], ax: 1.155, L: 1.78, W: .8 },
  lancer: { x: -1.2, z: 10.45, yaw: 90, k: [-11, 11], cell: [500, 350], ax: 1.35, L: 2.25, W: .84 },
  corolla: { x: 6.4, z: 10.45, yaw: 90, k: [-11, 11], cell: [500, 350], ax: 1.32, L: 2.2, W: .83 },
};
export const STEP = 4, COLS = 5;

// ---- paths: a list of pieces driven by the rear axle, so the nose swings the way a real car's does
function trace(c, back, parts, x, z, yaw) { // back: the path is driven in reverse
  const pts = [], ds = .04; let s = 0; const put = () => pts.push([s, x + Math.sin(yaw) * c.ax, z + Math.cos(yaw) * c.ax, yaw]); put();
  for (const [len, turn] of parts) { const n = Math.max(1, Math.round(len / ds)), d = len / n, t = turn * RAD / n; for (let i = 0; i < n; i++) { yaw += t / 2; x += Math.sin(yaw) * d; z += Math.cos(yaw) * d; yaw += t / 2; s += d; put(); } }
  return pts;
}
const S = (dz, deg) => { const r = Math.abs(dz) / 2 / (1 - Math.cos(deg * RAD)), len = r * deg * RAD, sg = dz > 0 ? -1 : 1; return [[len, sg * deg], [len, -sg * deg]]; }; // sideways shift: turn, then straighten
const flip = (pts) => { const T = pts[pts.length - 1][0]; return pts.map(p => [T - p[0], p[1], p[2], p[3]]).reverse(); };
export function route(id, out) { // [{ pts, sec, blink: 'left' | 'right' | '', wait }]
  const c = CARS[id], y = c.yaw * RAD, rx = c.x - Math.sin(y) * c.ax, rz = c.z - Math.cos(y) * c.ax;
  if (id === 'mini') { // down the driveway nose first, left into the lane; coming home it passes the driveway and backs in
    const r = 3.6, down = LANE - r - rz, turn = [[down, 0], [r * Math.PI / 2, 90]], a = trace(c, 0, turn, rx, rz, y), e = a[a.length - 1];
    if (out) return [{ pts: trace(c, 0, [...turn, [GO - e[1], 0]], rx, rz, y), sec: 3.3, blink: 'left', wait: 1 }];
    return [{ pts: trace(c, 0, [[e[1] + 12, 0]], FROM - c.ax, LANE, 90 * RAD), sec: 1.9, blink: 'left', stop: 1 }, { pts: flip(a), sec: 2.4, blink: 'left', wait: .45, stop: 1 }];
  }
  const dz = LANE - c.z, sh = S(dz, 24), q = trace(c, 0, sh, rx, rz, y), e = q[q.length - 1];
  if (out) return [{ pts: trace(c, 0, [...sh, [Math.max(0, GO - e[1]), 0]], rx, rz, y), sec: id === 'lancer' ? 2.9 : 2.3, blink: 'right', wait: 1 }];
  const back = S(-dz, id === 'corolla' ? 38 : 34), w = trace(c, 0, back, 0, 0, y), run = c.x - (w[w.length - 1][1] - w[0][1]) - FROM;
  return [{ pts: trace(c, 0, [[run, 0], ...back], FROM - c.ax, LANE, y), sec: id === 'lancer' ? 2.6 : 3.3, blink: 'left', stop: 1 }];
}
export const at = (pts, s) => { let a = 0, b = pts.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (pts[m][0] <= s) a = m; else b = m; } const p = pts[a], q = pts[b], f = Math.max(0, Math.min(1, (s - p[0]) / (q[0] - p[0] || 1))); return p.map((v, i) => v + (q[i] - v) * f); };

// ---- drawing: which picture to show for a pose, where, and how big
export function pose(id, x, z, yaw) {
  const c = CARS[id], [x0, y0, d0] = spot(c.x, .7, c.z), [px, py, d] = spot(x, .7, z), k = Math.round(((yaw - azim(x, z)) - (c.yaw * RAD - azim(c.x, c.z))) / RAD / STEP);
  return { x: px, y: py, scale: d0 / d, i: Math.max(c.k[0], Math.min(c.k[1], k)) - c.k[0] };
}
// indicator lenses on one side: only the ones facing us
export function lamps(id, x, z, yaw, side) {
  const c = CARS[id], s = side === 'left' ? 1 : -1, cs = Math.cos(yaw), sn = Math.sin(yaw), w = (a, b) => [a * cs + b * sn, -a * sn + b * cs]; // car's left is +a, its nose is +b
  return [[s * (c.W - .1), .62, c.L - .06, 0, 1], [s * (c.W - .1), .74, -c.L + .03, 0, -1], [s * (c.W + .1), 1, c.L - 1.62, s, 0]].map(([a, h, b, na, nb]) => { const [dx, dz] = w(a, b), [nx, nz] = w(na, nb), p = [x + dx, h + .12, z + dz], q = spot(...p), v = unit(sub(EYE, p)); return { x: q[0], y: q[1], on: nx * v[0] + nz * v[2] > .12, r: 460 / q[2] }; });
}
export const edge = () => { const a = spot(8.8, .1, LANE - 1), b = spot(8.8, .1, LANE + 1), l = spot(-8.8, .1, LANE), dir = [b[0] - a[0], b[1] - a[1]], n = unit([-dir[1], dir[0], 0]), sg = n[0] < 0 ? -1 : 1, nx = n[0] * sg, ny = n[1] * sg, half = (Math.abs(nx) * W + Math.abs(ny) * H) / 2, to = (p) => ((p[0] - W / 2) * nx + (p[1] - H / 2) * ny + half) / (2 * half) * 100; return { deg: Math.atan2(nx, -ny) / RAD, left: to(l), right: to(a) }; }; // cars fade out exactly where the street ends
