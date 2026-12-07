export const uid = () => crypto.randomUUID(),
  dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
  add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]],
  unit = (a, b) => add([0, 0], add(b, a, -1), 1 / (dist(a, b) || 1)),
  normal = ([x, y]) => [-y, x],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1],
  clamp = (n, a, b) => Math.max(a, Math.min(b, n)),
  len = (p) => p.slice(1).reduce((s, b, i) => s + dist(p[i], b), 0);
export function at(p, s, d = 0) {
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1],
      b = p[i],
      l = dist(a, b);
    if (s <= l || i === p.length - 1) {
      let u = unit(a, b);
      return add(add(a, u, s), normal(u), d);
    }
    s -= l;
  }
}
export function nearest(p, q) {
  let r = { gap: Infinity },
    s = 0;
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1],
      b = p[i],
      u = unit(a, b),
      l = dist(a, b),
      v = clamp(dot(add(q, a, -1), u), 0, l),
      pt = add(a, u, v),
      gap = dist(q, pt);
    if (gap < r.gap) r = { gap, pt, s: s + v, i, u };
    s += l;
  }
  return r;
}
export function offset(p, d) {
  return p.map((a, i) => {
    let u = normal(unit(p[i - 1] || a, p[i - 1] ? a : p[1])),
      v = p[i + 1] ? normal(unit(a, p[i + 1])) : u;
    return add(a, add(u, v), d / Math.max(0.01, 1 + dot(u, v)));
  });
}
// Third coordinate holds the radius at a design intersection.
export function curve(p) {
  let out = [p[0]],
    prev = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1],
      b = p[i],
      c = p[i + 1],
      r = b[2] || 0;
    if (!r) {
      out.push(b);
      prev = 0;
      continue;
    }
    const u = unit(a, b),
      v = unit(b, c),
      angle = Math.atan2(dot(normal(u), v), dot(u, v)),
      t = r * Math.tan(Math.abs(angle) / 2);
    if (t + prev > dist(a, b) || t > dist(b, c) || Math.abs(angle) < 1e-6)
      throw Error("曲线空间不足或共线，请减小半径或调整交点");
    const start = add(b, u, -t),
      center = add(start, normal(u), Math.sign(angle) * r),
      alpha = Math.atan2(start[1] - center[1], start[0] - center[0]),
      n = Math.ceil(Math.abs(angle) * Math.max(24, Math.sqrt(r * 4)));
    for (let k = 0; k <= n; k++) {
      let x = alpha + (angle * k) / n;
      out.push(add(center, [Math.cos(x), Math.sin(x)], r));
    }
    prev = t;
  }
  out.push(p.at(-1));
  return out.filter((a, i) => !i || dist(a, out[i - 1]) > 1e-6);
}
export const line = (t) => offset(curve(t.p), t.d || 0);
export const templates = {
  "双侧式 · 2台2线": "PTTP",
  "岛式 · 1台2线": "TPT",
  "一岛一侧 · 2台3线": "PTTPT",
  "双岛式 · 2台3线": "TPTPT",
  "双岛式 · 2台4线": "TPTTPT",
  "双侧＋通过 · 2台4线": "PTTTTP",
  "单侧式 · 1台1线": "PT",
  "侧式 · 1台2线": "PTT",
  "两侧一岛 · 3台4线": "PTTPTTP",
  "三岛式 · 3台6线": "TPTTPTTPT",
  会让站: "TT",
};
export const track = (p, name, z = 0, extra = {}) => ({
  id: uid(),
  name,
  p,
  z,
  ...extra,
});
export function yard(
  source,
  s,
  layout,
  L,
  w,
  name,
  connect = true,
  alignment = 0,
) {
  if (
    !/^([PT]+)$/.test(layout) ||
    !layout.includes("T") ||
    layout.includes("PP") ||
    layout.length > 60
  )
    throw Error("横断面请使用 T 股道和 P 站台，避免相邻站台");
  const base = curve(source.p),
    id = uid(),
    items = [],
    tracks = [],
    pads = [],
    half = L / 2;
  let x = 0;
  for (let c of layout) {
    let width = c === "P" ? w : 4;
    items.push({ c, x: x + width / 2 });
    x += width + (c === "T" ? 1 : 0);
  }
  const ts = items.filter((a) => a.c === "T"),
    mid =
      alignment < 0
        ? ts[0].x
        : alignment > 0
          ? ts.at(-1).x
          : (ts[0].x + ts.at(-1).x) / 2;
  const old = source.members || [source],
    n = Math.min(ts.length, old.length),
    first =
      alignment < 0
        ? 0
        : alignment > 0
          ? ts.length - n
          : Math.floor((ts.length - n) / 2);
  const span = Math.max(...ts.map((a) => Math.abs(a.x - mid))),
    ramp = Math.max(60, span * 9),
    a = s - half,
    b = s + half,
    full = len(base);
  if (a < 0 || b > full) throw Error("站台超出轨道范围，请缩短或移动中心");
  const sample = (start, end, f) => {
    let n = Math.max(2, Math.ceil((end - start) / 3));
    return Array.from({ length: n + 1 }, (_, i) => {
      let q = start + ((end - start) * i) / n;
      return at(base, q, f(q));
    });
  };
  const ease = (q) => {
    let u = clamp((Math.abs(q - s) - half) / ramp, 0, 1);
    return u * u * (3 - 2 * u);
  };
  for (let [i, t] of ts.entries()) {
    let j = i - first,
      o = old[j],
      d = t.x - mid,
      feed = old[clamp(j, 0, n - 1)],
      from = feed.d || 0,
      transition = o ? Math.abs(d - from) > 0.001 : connect;
    if (transition && (a < ramp || b + ramp > full))
      throw Error("两端需各预留 " + Math.ceil(ramp) + " m 过渡空间");
    let start = a - (transition ? ramp : 0),
      end = b + (transition ? ramp : 0),
      p = sample(start, end, (q) => d + (from - d) * ease(q));
    if (o) {
      const ref = offset(base, from);
      let walk = 0,
        pre = [],
        post = [];
      base.forEach((v, k) => {
        if (k) walk += dist(v, base[k - 1]);
        if (walk < start - 0.001) pre.push(ref[k]);
        if (walk > end + 0.001) post.push(ref[k]);
      });
      p = transition ? [...pre, ...p, ...post] : ref;
    }
    tracks.push(
      track(p, o?.name || name + " · " + (i + 1) + "道", source.z, {
        id: o?.id || uid(),
        yard: id,
        number: String(i + 1),
        feed: !o && connect ? feed.id : null,
      }),
    );
  }
  for (let [i, t] of items.entries())
    if (t.c === "P") {
      let k = items.slice(0, i).filter((a) => a.c === "T").length;
      pads.push({
        id: uid(),
        name: pads.length + 1 + "站台",
        yard: id,
        p: sample(a, b, () => t.x - mid - 0.5),
        width: w,
        faces: tracks.slice(Math.max(0, k - 1), k + 1).map((t) => t.id),
      });
    }
  return {
    id,
    name,
    z: source.z,
    pt: at(base, s),
    old: structuredClone(old.slice(0, n).map(({ members, ...t }) => t)),
    tracks,
    pads,
  };
}
// Isolate the construction area so another station can be placed on either approach.
export function isolate(group, s, L, layout, w) {
  const p = group[0].p,
    b = curve(p),
    total = len(b),
    tails = [],
    local = [];
  const pad = L / 2 + Math.max(65, (layout.length * (w + 5) * 9) / 2 + 10);
  let a = Math.max(0, s - pad),
    end = Math.min(total, s + pad);
  if (a < 10) a = 0;
  if (total - end < 10) end = total;
  function slice(x, y) {
    let walk = 0,
      res = [at(b, x)];
    for (let i = 1; i < b.length; i++) {
      walk += dist(b[i - 1], b[i]);
      if (walk > x + 0.001 && walk < y - 0.001) res.push(b[i].slice(0, 2));
    }
    res.push(at(b, y));
    return res;
  }
  const before = uid(),
    after = uid(),
    inside = uid();
  for (let t of group) {
    if (a) tails.push({ ...t, id: uid(), g: before, p: slice(0, a) });
    if (end < total)
      tails.push({ ...t, id: uid(), g: after, p: slice(end, total) });
    local.push({
      ...t,
      g: inside,
      p: a || end < total ? slice(a, end) : clonePoints(p),
    });
  }
  return { tails, local, s: s - a };
}
function clonePoints(p) {
  return p.map((v) => v.slice());
}
