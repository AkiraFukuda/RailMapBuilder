import {
  line,
  dist,
  len,
  nearest,
  unit,
  dot,
  add,
  normal,
} from "./geometry.js";
// A directed port is a track, a longitudinal position, and a travel direction.
// Traversing a switch preserves the tangent direction, even in reverse search.
export function route(tracks, start, goal, crossings = []) {
  const rows = tracks.map((t) => {
    let p = line(t),
      L = len(p);
    return { t, p, L, cuts: [0, L] };
  });
  const by = (id) => rows.find((r) => r.t.id === id);
  const links = [];
  function link(a, s, d, b, r, e) {
    a.cuts.push(s);
    b.cuts.push(r);
    links.push([a, s, d, b, r, e], [b, r, -e, a, s, -d]);
  }
  for (let a of rows) {
    const { t, p, L } = a;
    for (let i of [0, 1]) {
      let q = i ? p.at(-1) : p[0],
        s = i ? L : 0,
        d = i ? 1 : -1;
      let parent = by(t.feed || t.links?.[i]);
      if (parent) {
        let n = nearest(parent.p, q),
          u = i ? unit(p.at(-2), q) : unit(p[1], q);
        if (n.gap < 0.2) link(a, s, d, parent, n.s, dot(u, n.u) >= 0 ? 1 : -1);
        continue;
      }
      for (let b of rows)
        if (b !== a) {
          for (let j of [0, 1]) {
            if (
              b.t.feed ||
              b.t.links?.[j] ||
              t.breaks?.includes(i) ||
              b.t.breaks?.includes(j)
            )
              continue;
            if ((i ? (t.end ?? t.z) : t.z) !== (j ? (b.t.end ?? b.t.z) : b.t.z))
              continue;
            if (dist(q, j ? b.p.at(-1) : b.p[0]) < 0.02)
              link(a, s, d, b, j ? b.L : 0, j ? -1 : 1);
          }
        }
    }
  }
  for (let c of crossings) {
    let a = by(c.a),
      b = by(c.b);
    if (!a || !b || a.t.z !== b.t.z || !c.kind) continue;
    let x = nearest(a.p, c.pt),
      y = nearest(b.p, c.pt);
    if (x.gap > 0.1 || y.gap > 0.1) continue;
    let d = dot(x.u, y.u) < 0 ? -1 : 1;
    if (c.kind === 1 || c.kind === 3) link(a, x.s, 1, b, y.s, d);
    if (c.kind === 2 || c.kind === 3) link(a, x.s, -1, b, y.s, -d);
  }
  let a = by(start.t.id),
    b = by(goal.t.id);
  a.cuts.push(start.s);
  b.cuts.push(goal.s);
  for (let r of rows) r.cuts = [...new Set(r.cuts)].sort((x, y) => x - y);
  const queue = [[-1], [1]].map(([d]) => [a, start.s, d, [a.t.id]]),
    seen = new Set();
  for (let [r, s, d, ids] of queue) {
    if (r === b && Math.abs(s - goal.s) < 0.0001) return ids;
    let key = [r.t.id, s, d].join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    let next = r.cuts[r.cuts.indexOf(s) + d];
    if (next !== undefined) queue.push([r, next, d, ids]);
    for (let [x, u, v, y, w, k] of links)
      if (x === r && u === s && v === d)
        queue.push([y, w, k, [...ids, y.t.id]]);
  }
  return [];
}
export function crossing(tracks, q, tolerance) {
  let near = tracks
    .map((t) => ({ t, ...nearest(line(t), q) }))
    .filter((h) => h.gap < tolerance)
    .sort((a, b) => a.gap - b.gap);
  for (let [i, a] of near.entries())
    for (let b of near.slice(i + 1)) {
      let n = normal(b.u),
        det = dot(a.u, n);
      if (Math.abs(det) < 0.001) continue;
      let pt = add(a.pt, a.u, dot(add(b.pt, a.pt, -1), n) / det);
      if (
        dist(pt, q) < tolerance &&
        [a, b].every((h) => {
          let p = line(h.t),
            r = nearest(p, pt);
          return r.gap < 0.1 && r.s > 0.1 && r.s < len(p) - 0.1;
        })
      )
        return { a: a.t.id, b: b.t.id, pt };
    }
}
