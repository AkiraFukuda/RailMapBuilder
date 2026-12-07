import { route, crossing } from "./topology.js";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import {
  createIcons,
  TramFront,
  MousePointer2,
  Route,
  Waypoints,
  Spline,
  CopyPlus,
  Scissors,
  GitBranch,
  Shuffle,
  Building2,
  PanelTop,
  Ruler,
  Trash2,
  Undo2,
  Redo2,
  Save,
  Moon,
  CircleHelp,
  Plus,
  Minus,
  Compass,
  Scan,
  MapPin,
  TrainTrack,
  Layers,
  Network,
  FolderOpen,
  ArrowUpDown,
} from "lucide";
import { get, set, del, entries } from "idb-keyval";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import {
  uid,
  clamp,
  dist,
  unit,
  normal,
  add,
  dot,
  at,
  nearest,
  len,
  offset,
  line,
  curve,
  templates,
  track,
  yard,
  isolate,
} from "./geometry.js";
const icons = {
  TramFront,
  MousePointer2,
  Route,
  Waypoints,
  Spline,
  CopyPlus,
  Scissors,
  GitBranch,
  Shuffle,
  Building2,
  PanelTop,
  Ruler,
  Trash2,
  Undo2,
  Redo2,
  Save,
  Moon,
  CircleHelp,
  Plus,
  Minus,
  Compass,
  Scan,
  MapPin,
  TrainTrack,
  Layers,
  Network,
  FolderOpen,
  ArrowUpDown,
};
const $ = (s) => document.querySelector(s),
  el = (id) => document.getElementById(id),
  icon = (s) => '<i data-lucide="' + s + '"></i>',
  paint = () => createIcons({ icons }),
  clone = structuredClone,
  esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;")
      .replaceAll(">", "&gt;");
const levels = Array.from({ length: 12 }, (_, i) => 5 - i),
  floor = (z) => (z > 0 ? "高架 " + z : z < 0 ? "地下 " + -z : "地面");
const fresh = () => ({
  id: uid(),
  version: 1,
  name: "未命名铁路",
  origin: [118.79, 32.06],
  tracks: [],
  yards: [],
  pads: [],
  marks: [],
  custom: {},
  base: "OSM",
  opacity: 75,
  view: [118.79, 32.06, 15, 0],
  hidden: [],
  refs: [],
});
let db = await get("last"),
  p = db && (await get("p:" + db));
const addYard = (y) => {
  p.tracks.push(...(y.tails || []));
  p.tracks = p.tracks
    .filter((t) => !y.old.some((o) => o.id === t.id))
    .concat(y.tracks);
  p.pads.push(...y.pads);
  let { pads, tracks, tails, ...record } = y;
  p.yards.push({ ...record, station: y.station || uid() });
};
if (!p) {
  p = fresh();
  p.name = "江湾铁路 · 示例";
  let g = uid(),
    pts = [
      [-2000, 650],
      [-740, 85, 700],
      [720, -80, 800],
      [1750, -610],
    ];
  let pair = [-2.5, 2.5].map((d, i) =>
    track(pts, "江湾线 · " + (i + 1), 0, { d, g }),
  );
  let cut = isolate(pair, nearest(curve(pts), [0, 0]).s, 310, "PTTTTP", 9);
  addYard({
    ...yard(
      { ...cut.local[0], members: cut.local },
      cut.s,
      "PTTTTP",
      310,
      9,
      "江湾站",
    ),
    tails: cut.tails,
  });
  p.tracks.push(
    track(
      [
        [-1250, -560],
        [-270, -400, 360],
        [300, 460, 550],
        [1390, 540],
      ],
      "南北联络线",
      1,
    ),
  );
  p.view[2] = 16.15;
}
let active = "v",
  tab = 0,
  z = 0,
  visibility = 0,
  sel = null,
  node = -1,
  draft = [],
  hover,
  preview,
  drag,
  first,
  err = "",
  history = [],
  future = [],
  timer,
  notice,
  space = false,
  dirty = false,
  chosen = [],
  path = [],
  option = {
    count: 1,
    gap: 5,
    R: 300,
    layout: "PTTP",
    length: 300,
    width: 10,
    connect: true,
    align: 0,
    name: "新车站",
    station: "",
    end: -1,
    side: 1,
  };
const tools = {
  v: ["mouse-pointer-2", "选择", "拖动节点编辑 · 双击直线插点 · 双击端点延长"],
  l: ["route", "绘制轨道", "点击放点，右键或 Enter 完成 · Backspace 回退"],
  c: ["spline", "圆曲线", "选择折点后输入半径，或拖动折点调整"],
  p: ["copy-plus", "平行扩建", "点击既有轨道增加平行线"],
  s: ["scissors", "分割", "点击轨道切断为两段"],
  w: ["git-branch", "道岔", "点击母线，再点击支线终点"],
  x: ["shuffle", "渡线", "依次点击两条轨道的连接位置"],
  i: ["waypoints", "交叉", "点击两轨交叉点设置通行关系"],
  b: ["building-2", "车站", "沿轨道选择车站中心 · F 镜像"],
  a: ["panel-top", "添加站台", "点击站内股道确定站台中心"],
  e: ["arrow-up-down", "高度过渡", "选中轨道指定终点层"],
  m: ["ruler", "测量", "逐点测距 · Esc 清空"],
  t: ["network", "连通测试", "依次选择两条轨道检查连接"],
  d: ["trash-2", "删除", "点击对象删除"],
};
function msg(t) {
  el("notice").textContent = t;
  clearTimeout(notice);
  notice = setTimeout(() => (el("notice").textContent = ""), 3700);
}
function all() {
  return [...p.yards, ...p.pads, ...p.tracks];
}
const obj = (id) => all().find((t) => t.id === id),
  selected = () => obj(sel),
  isTrack = (t) => p.tracks.includes(t),
  isPad = (t) => p.pads.includes(t),
  isYard = (t) => p.yards.includes(t);
const LL = maplibregl.MercatorCoordinate,
  origin = () => LL.fromLngLat(p.origin);
function lng(a) {
  let o = origin(),
    k = o.meterInMercatorCoordinateUnits();
  return new LL(o.x + a[0] * k, o.y + a[1] * k).toLngLat().toArray();
}
function xy(ll) {
  let o = origin(),
    v = LL.fromLngLat(ll),
    k = o.meterInMercatorCoordinateUnits();
  return [(v.x - o.x) / k, (v.y - o.y) / k];
}
const sources = {
  OSM: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  浅色: "https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
  深色: "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png",
  纯色: "",
  "自定义 XYZ": "",
};
function style() {
  const url = p.base === "自定义 XYZ" ? p.url : sources[p.base],
    tiles = url && /^https:\/\//.test(url);
  return {
    version: 8,
    sources: tiles
      ? {
          base: {
            type: "raster",
            tiles: [url],
            tileSize: 256,
            maxzoom: 19,
            attribution:
              "© OpenStreetMap contributors" +
              (["浅色", "深色"].includes(p.base) ? " © CARTO" : ""),
          },
        }
      : {},
    layers: [
      {
        id: "bg",
        type: "background",
        paint: {
          "background-color":
            p.base === "深色" ? "#263343" : p.color || "#e7edea",
        },
      },
      ...(tiles
        ? [
            {
              id: "base",
              source: "base",
              type: "raster",
              paint: {
                "raster-opacity": p.opacity / 100,
                "raster-saturation": p.gray ? -1 : 0,
                "raster-brightness-max": (p.light || 100) / 100,
              },
            },
          ]
        : []),
    ],
  };
}
const map = new maplibregl.Map({
  container: "map",
  style: style(),
  center: p.view.slice(0, 2),
  zoom: p.view[2],
  bearing: p.view[3],
  pitchWithRotate: false,
  maxZoom: 23,
  preserveDrawingBuffer: true,
  doubleClickZoom: false,
  canvasContextAttributes: { preserveDrawingBuffer: true },
});
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }));
let tileWarning = false;
map.on("error", (e) => {
  if (e.sourceId === "base" && !tileWarning) {
    tileWarning = true;
    msg("底图未能加载，可在图层中更换底图或使用纯色背景");
  }
});
const canvas = el("rails"),
  ctx = canvas.getContext("2d"),
  px = (a) => {
    let q = map.project(lng(a));
    return [q.x, q.y];
  },
  world = (q) => xy(map.unproject(q)),
  scale = () => dist(px([0, 0]), px([1, 0])),
  fmt = (n) => (n > 1000 ? (n / 1000).toFixed(2) + " km" : n.toFixed(1) + " m");
function view() {
  return [...map.getCenter().toArray(), map.getZoom(), map.getBearing()];
}
async function save() {
  clearTimeout(timer);
  p.view = view();
  let project = p;
  try {
    await set("p:" + project.id, project);
    await set("last", project.id);
    if (!timerPending) {
      dirty = false;
      el("saved").textContent = "已保存";
    }
  } catch {
    msg("保存失败，请导出项目备份");
  }
}
let timerPending = false;
function changed() {
  dirty = timerPending = true;
  el("saved").textContent = "待保存";
  clearTimeout(timer);
  timer = setTimeout(() => {
    timerPending = false;
    save();
  }, 2000);
}
setInterval(() => {
  if (dirty) {
    timerPending = false;
    save();
  }
}, 30000);
setInterval(
  () =>
    set("snap:" + p.id + ":" + (Math.floor(Date.now() / 300000) % 20), {
      time: Date.now(),
      p,
    }),
  300000,
);
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
function commit(before) {
  p.crossings = (p.crossings || []).filter((c) =>
    [c.a, c.b].every((id) => obj(id) && nearest(line(obj(id)), c.pt).gap < 0.1),
  );
  history.push(before);
  if (history.length > 80) history.shift();
  future = [];
  changed();
  refresh();
}
function edit(f) {
  let old = clone(p);
  try {
    f();
    for (let t of p.tracks)
      if (t.p.length < 2 || len(line(t)) < 0.05) throw Error("轨道过短");
    commit(old);
  } catch (e) {
    p = old;
    msg(e.message);
    refresh();
  }
}
function back(redo = false) {
  if (draft.length && !redo) {
    draft.pop();
    draw();
    return;
  }
  let a = redo ? future : history,
    b = redo ? history : future;
  if (!a.length) return;
  b.push(p);
  p = a.pop();
  changed();
  reset();
  map.setStyle(style());
  refresh();
}
function reset() {
  sel = null;
  node = -1;
  first = preview = hover = null;
  draft = [];
  chosen = [];
  path = [];
  err = "";
}
function mode(k) {
  reset();
  active = k;
  refresh();
}
const hidden = (k) => p.hidden.includes(k),
  level = (t) => t.z ?? obj(t.yard)?.z ?? 0,
  dim = (t) => level(t) !== z && t.end !== z,
  visible = (t) =>
    !(dim(t) && visibility === 2) &&
    !hidden(
      isPad(t) ? "站台" : isYard(t) ? "车站" : t.links ? "连接线" : "轨道",
    );
function stroke(points, color, width, dash = [], fill = false) {
  if (!points.length) return;
  ctx.beginPath();
  points.forEach((v, i) => {
    let [x, y] = px(v);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.stroke();
  ctx.setLineDash([]);
}
function circle(q, r, color, edge = "#fff") {
  let [x, y] = px(q);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = edge;
  ctx.stroke();
  ctx.fill();
}
function label(a, text, dy = -17, color = "#14365a") {
  let [x, y] = px(a);
  ctx.font = "600 12px sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#fff";
  ctx.strokeText(text, x, y + dy);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + dy);
}
const polygon = (t) => [
  ...offset(t.p, t.width / 2),
  ...offset(t.p, -t.width / 2).reverse(),
];
function draw() {
  const ratio = devicePixelRatio,
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (
    canvas.width !== Math.round(w * ratio) ||
    canvas.height !== Math.round(h * ratio)
  ) {
    canvas.width = w * ratio;
    canvas.height = h * ratio;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineJoin = ctx.lineCap = "round";
  const k = scale(),
    s = selected(),
    detail = k > 0.38;
  for (let r of p.refs) if (!hidden("参考线")) stroke(r, "#9472b0", 2, [6, 5]);
  function render(t, ghost = false) {
    if (!ghost && !visible(t)) return;
    ctx.globalAlpha = ghost ? 0.78 : dim(t) && visibility === 0 ? 0.24 : 1;
    let on =
        t.id === sel ||
        chosen.includes(t.id) ||
        path.includes(t.id) ||
        (s && t.yard === s.id),
      clr = ghost
        ? "#049567"
        : on
          ? "#096cf0"
          : hover?.t === t
            ? "#0891b2"
            : level(t) > 0
              ? "#865339"
              : p.base === "深色"
                ? "#d9e8fc"
                : "#254968";
    if (t.width) {
      if (detail || ghost)
        stroke(
          polygon(t),
          on ? "#087af4" : "#517488",
          1.3,
          [],
          ghost ? "#93efd3" : on ? "#a1d1ff" : "#bad3dd",
        );
      if (detail && k > 2 && !hidden("编号"))
        label(at(t.p, len(t.p) / 2), t.name, 3);
    } else if (t.pt) {
      circle(t.pt, 5, "#fff", "#1550ab");
      if (!hidden("站名")) label(t.pt, t.name, -21);
    } else {
      let l = line(t),
        width = clamp(k * 1.35, 2.6, 10);
      if (on || ghost || detail)
        stroke(l, on ? "#bbdcff" : "#ffffff", width + 3);
      stroke(l, clr, width, level(t) < 0 ? [7, 4] : []);
      if (k > 2.8 && level(t) >= 0) stroke(l, "#e8eff3", width * 0.48);
      if (t.links || t.feed)
        for (let a of [l[0], l.at(-1)]) circle(a, 3, "#168795");
      if (t.number && k > 2 && !hidden("编号"))
        label(at(l, len(l) / 2 + 37), t.number + "道", -6);
      if (t.end != null) label(at(l, len(l) / 2), t.z + " → " + t.end);
    }
    ctx.globalAlpha = 1;
  }
  for (let t of [...p.tracks, ...p.pads].sort((a, b) => level(a) - level(b)))
    render(t);
  for (let t of p.yards) render(t);
  for (let c of p.crossings || [])
    if (obj(c.a) && obj(c.b) && visible(obj(c.a)) && visible(obj(c.b))) {
      circle(c.pt, 5, c.kind ? "#168795" : "#b37524");
      if (detail) label(c.pt, ["菱形", "单交 A", "单交 B", "复交"][c.kind]);
    }
  if (preview)
    for (let t of [...preview.tracks, ...preview.pads]) render(t, true);
  if (s?.p && visible(s)) {
    let a = s.width ? [s.p[0], s.p.at(-1)] : offset(s.p, s.d || 0);
    if (a.length < 250 || s.width)
      a.forEach((q, i) =>
        circle(q, i === node ? 6 : 4, i === node ? "#f78919" : "#1471e8"),
      );
  }
  if (first) circle(first.pt, 6, "#f39826");
  if (hover && ["l", "w", "x", "m"].includes(active)) {
    let ps = [...draft, hover.pt];
    if (first) ps.unshift(first.pt);
    if (ps.length > 1) {
      for (let d of active === "l" ? spacing() : [0])
        stroke(offset(ps, d), "#038e65", 2, [6, 4]);
      label(hover.pt, fmt(len(ps)));
    }
    for (let q of draft) circle(q, 4, "#008466");
    circle(hover.pt, 5, hover.snap ? "#e57919" : "#13936e");
  }
  el("zoom").textContent = "Z " + map.getZoom().toFixed(1);
}
map.on("move", draw);
map.on("resize", draw);
map.on("moveend", () => {
  p.view = view();
  changed();
});
const spacing = () =>
  Array.from(
    { length: option.count },
    (_, i) => (i - (option.count - 1) / 2) * option.gap,
  );
const members = (t) =>
  t.g ? p.tracks.filter((o) => o.g === t.g).sort((a, b) => a.d - b.d) : [t];
const locked = (t) =>
  t.links ||
  t.feed ||
  p.tracks.some((o) => o.feed === t.id || o.links?.includes(t.id)) ||
  p.pads.some((o) => o.faces.includes(t.id));
function free(t) {
  if (members(t).some(locked)) throw Error("请先移除关联道岔、渡线或站台");
}
function find(q, only = false) {
  let best = { gap: Infinity, pt: q },
    k = scale();
  for (let t of all().reverse()) {
    if (!visible(t) || (visibility !== 1 && dim(t)) || (only && !isTrack(t)))
      continue;
    let r = t.pt
      ? { gap: dist(q, t.pt), pt: t.pt }
      : nearest(t.width ? t.p : line(t), q);
    if (
      r.gap * k < 9 + ((t.width || 0) * k) / 2 &&
      (r.gap < best.gap || t.pt || (t.width && r.gap < t.width / 2))
    )
      best = { ...r, t };
  }
  return best;
}
function snappoint(q, off) {
  let hit = { pt: q },
    gap = 11 / scale();
  if (off || p.noSnap) return hit;
  for (let t of p.tracks)
    if (visible(t) && !dim(t)) {
      let a = line(t);
      for (let v of [a[0], a.at(-1)])
        if (dist(q, v) < gap) {
          gap = dist(q, v);
          hit = { pt: v.slice(0, 2), snap: true, t };
        }
    }
  return hit;
}
function build(h) {
  let t = h.t;
  if (!t || !isTrack(t) || t.yard || locked(t))
    throw Error("请选未建站且未锁定的轨道");
  let group = members(t),
    n = option.layout.split("T").length - 1;
  if (group.length > n)
    group = [t, ...group.filter((v) => v !== t)]
      .slice(0, n)
      .sort((a, b) => a.d - b.d);
  if (group.some(locked)) throw Error("关联轨道已锁定");
  let cut = isolate(
    group,
    nearest(curve(t.p), h.pt).s,
    option.length,
    option.layout,
    option.width,
  );
  let y = yard(
    { ...cut.local[0], members: cut.local },
    cut.s,
    option.layout,
    option.length,
    option.width,
    option.name,
    option.connect,
    option.align,
  );
  y.tails = cut.tails;
  y.station = option.station || uid();
  return y;
}
function remove(t) {
  if (!t) return;
  if (
    !confirm(
      "删除「" +
        t.name +
        "」" +
        (isYard(t) ? "及本站场新增设施，并恢复原轨道？" : "？"),
    )
  )
    return;
  edit(() => {
    if (isYard(t)) {
      let ids = p.tracks.filter((v) => v.yard === t.id).map((v) => v.id);
      if (
        p.tracks.some(
          (v) => v.yard !== t.id && v.links?.some((id) => ids.includes(id)),
        )
      )
        throw Error("请先删除外部连接");
      p.tracks = p.tracks.filter((v) => v.yard !== t.id).concat(t.old);
      p.pads = p.pads.filter((v) => v.yard !== t.id);
      p.yards = p.yards.filter((v) => v !== t);
    } else if (isPad(t)) p.pads = p.pads.filter((v) => v !== t);
    else {
      if (
        p.tracks.some((v) => v.links?.includes(t.id) || v.feed === t.id) ||
        p.pads.some((v) => v.faces.includes(t.id))
      )
        throw Error("请先删除关联设施");
      p.tracks = p.tracks.filter((v) => v !== t);
    }
    reset();
  });
}
function expand(t, side = option.side, n = option.count) {
  edit(() => {
    if (t.yard && t.feed) throw Error("请先解除连接");
    let m = members(t),
      g = t.g || uid();
    t.g = g;
    t.d ??= 0;
    for (let i = 1; i <= n; i++) {
      let sign = side || (i % 2 ? -1 : 1),
        d = (sign < 0 ? m[0].d : m.at(-1).d) || 0;
      p.tracks.push(
        track(clone(t.p), "平行线 " + (p.tracks.length + 1), t.z, {
          g,
          d: d + sign * (side ? i : Math.ceil(i / 2)) * option.gap,
          yard: t.yard,
        }),
      );
    }
  });
}
function setPoints(t, pts) {
  if (pts.some((v, i) => i && dist(v, pts[i - 1]) < 0.05))
    throw Error("控制点重合");
  curve(pts);
  for (let o of members(t)) o.p = clone(pts);
}
function finish() {
  if (active === "l" && draft.length >= 2) {
    edit(() => {
      let g = option.count > 1 ? uid() : undefined;
      if (first?.extend) {
        let t = first.t;
        free(t);
        let a = draft.slice(1).map((q) => add(q, first.delta));
        setPoints(t, first.start ? [...a.reverse(), ...t.p] : [...t.p, ...a]);
      } else
        for (let d of spacing())
          p.tracks.push(
            track(clone(draft), "轨道 " + (p.tracks.length + 1), z, { g, d }),
          );
      reset();
    });
  } else {
    reset();
    refresh();
  }
}
function join(a, b, kind) {
  if (a.t === b.t || dist(a.pt, b.pt) < 1 || a.t.z !== (b.t?.z ?? z))
    throw Error("请选择同层不同轨道并留出距离");
  const v = unit(a.pt, b.pt),
    l = dist(a.pt, b.pt),
    control = (h) =>
      add(h.pt, h.u, Math.sign(dot(v, h.u)) * l * 0.35 * (h === a ? 1 : -1)),
    c = control(a),
    d = b.t ? control(b) : b.pt;
  let pts = Array.from({ length: 33 }, (_, i) => {
    let x = i / 32,
      y = 1 - x;
    return [0, 1].map(
      (k) =>
        a.pt[k] * y ** 3 +
        3 * c[k] * y * y * x +
        3 * d[k] * y * x * x +
        b.pt[k] * x ** 3,
    );
  });
  p.tracks.push(
    track(pts, kind, a.t.z, { links: [a.t.id, b.t?.id].filter(Boolean) }),
  );
}
function click(q, e) {
  let h = find(q, !["v", "d"].includes(active)),
    t = h.t;
  if (active === "m" || active === "l") {
    let v = snappoint(q, e.shiftKey).pt;
    if (!draft.length || dist(v, draft.at(-1)) > 0.1) draft.push(v);
    el("undo").disabled = false;
    draw();
    return;
  }
  if (active === "v") {
    if (e.ctrlKey && t) {
      chosen = [...new Set([...chosen, sel, t.id].filter(Boolean))];
    } else chosen = [];
    sel = t?.id;
    node = -1;
    refresh();
    return;
  }
  if (active === "i") {
    let c = crossing(
      p.tracks.filter((v) => visible(v)),
      q,
      12 / scale(),
    );
    if (!c) return msg("请靠近两条轨道的交叉点");
    if (obj(c.a).z !== obj(c.b).z) return msg("不同高度层 · 立体交叉");
    show(
      "交叉通行关系",
      "<p>" +
        esc(obj(c.a).name) +
        " × " +
        esc(obj(c.b).name) +
        "</p>" +
        ["菱形交叉 · 不换线", "单式交分 A", "单式交分 B", "复式交分"]
          .map((v, i) => row(btn("kind" + i, v)))
          .join(""),
    );
    for (let i = 0; i < 4; i++)
      on("kind" + i, () => {
        dialog.close();
        edit(() => {
          p.crossings = (p.crossings || []).filter(
            (v) => dist(v.pt, c.pt) > 0.1,
          );
          p.crossings.push({ ...c, kind: i });
        });
      });
    return;
  }
  if (!t && !(active === "w" && first)) return msg("请点击可见轨道");
  switch (active) {
    case "d":
      return remove(t);
    case "p":
      return expand(t);
    case "e":
      return edit(() => {
        free(t);
        t.end = option.end;
      });
    case "c":
      sel = t.id;
      node = offset(t.p, t.d || 0).findIndex((v) => dist(q, v) * scale() < 16);
      refresh();
      return;
    case "s":
      return edit(() => {
        free(t);
        let l = line(t);
        if (h.s < 0.1 || h.s > len(l) - 0.1) throw Error("请选择区段中部");
        t.p = [...l.slice(0, h.i), h.pt];
        delete t.g;
        t.d = 0;
        t.breaks = [1];
        p.tracks.push({
          ...t,
          id: uid(),
          breaks: [0],
          name: t.name + " B",
          p: [h.pt, ...l.slice(h.i)],
        });
      });
    case "b":
      return edit(() => {
        let y = build(h);
        addYard(y);
        mode("v");
        sel = y.id;
        z = y.z;
      });
    case "a":
      return edit(() => {
        if (!t.yard) throw Error("请先选择站内股道");
        let l = line(t),
          s = h.s - option.length / 2;
        if (s < 0 || s + option.length > len(l))
          throw Error("长度超过股道范围");
        let side = Math.sign(dot(add(q, h.pt, -1), normal(h.u))) || 1;
        p.pads.push({
          id: uid(),
          yard: t.yard,
          name: "新增站台",
          width: option.width,
          faces: [t.id],
          p: Array.from({ length: 61 }, (_, j) =>
            at(l, s + (j * option.length) / 60, side * (option.width / 2 + 2)),
          ),
        });
      });
    case "w":
    case "x":
    case "t":
      if (!first) {
        first = h;
        msg(active === "w" ? "点击支线终点" : "请选择目标轨道");
        draw();
        return;
      }
      if (active === "t") {
        path = route(p.tracks, first, h, p.crossings);
        first = null;
        msg(path.length ? "连通 · " + path.length + " 条轨道" : "未找到连接");
        draw();
        return;
      }
      if (confirm("创建" + (active === "w" ? "分支道岔" : "渡线") + "？"))
        edit(() => {
          join(first, h, active === "w" ? "分支道岔" : "单渡线");
          first = null;
        });
  }
}
const box = el("map"),
  pos = (e) => {
    let r = box.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
let start;
box.addEventListener(
  "mousedown",
  (e) => {
    start = pos(e);
    if (e.button === 1 || (space && e.button === 0)) {
      e.preventDefault();
      e.stopPropagation();
      drag = { pan: start };
      return;
    }
    if (e.button !== 0) return;
    let t = selected(),
      q = world(start);
    if (t?.p && ["v", "c"].includes(active)) {
      let a = isPad(t) ? [t.p[0], t.p.at(-1)] : offset(t.p, t.d || 0),
        i = a.findIndex((v) => dist(v, q) * scale() < 10);
      if (i >= 0) {
        e.stopPropagation();
        node = i;
        drag = {
          old: clone(p),
          id: t.id,
          i,
          q,
          rad: e.altKey || active === "c",
        };
        return;
      }
    }
    if (active !== "v" || find(q).t) e.stopPropagation();
  },
  true,
);
window.addEventListener("mousemove", (e) => {
  let m = pos(e),
    q = world(m);
  if (drag?.pan) {
    map.panBy(add(drag.pan, m, -1), { animate: false });
    drag.pan = m;
    return;
  }
  if (drag) {
    if (dist(m, start) < 3 && !drag.moved) return;
    drag.moved = true;
    let t = obj(drag.id),
      i = drag.i,
      orig = [...drag.old.tracks, ...drag.old.pads].find((v) => v.id === t.id);
    try {
      if (t.width) {
        let a = orig.p,
          k = i ? a.length - 1 : 0,
          u = i ? unit(a[k - 1], a[k]) : unit(a[1], a[0]),
          change = dot(add(q, a[k], -1), u);
        t.p = resizePad(a, len(a) + change, i ? "起点" : "终点");
      } else {
        free(t);
        let a = clone(orig.p);
        if (drag.rad && i && i < a.length - 1) a[i][2] = dist(q, a[i]);
        else {
          const next = add(a[i], add(q, drag.q, -1)),
            snap = snappoint(next, e.shiftKey);
          a[i] = [
            ...(snap.snap && snap.t.id !== t.id ? snap.pt : next),
            a[i][2] || 0,
          ];
        }
        setPoints(t, a);
      }
      err = "";
      draw();
    } catch (ex) {
      err = ex.message;
      msg(err);
    }
    return;
  }
  if (m[0] < 0 || m[1] < 0 || m[0] > box.clientWidth || m[1] > box.clientHeight)
    return;
  el("coord").textContent = lng(q)
    .reverse()
    .map((v) => v.toFixed(5))
    .join(", ");
  hover = ["m", "l"].includes(active)
    ? snappoint(q, e.shiftKey)
    : find(q, !["v", "d"].includes(active));
  if (active === "b") {
    preview = null;
    try {
      preview = build(hover);
      el("hint").textContent = tools.b[2];
    } catch (ex) {
      el("hint").textContent = ex.message;
    }
  }
  draw();
});
window.addEventListener("mouseup", (e) => {
  let d = drag;
  drag = null;
  if (d) {
    if (d.pan) return;
    if (d.moved) {
      if (err) {
        p = d.old;
        err = "";
      } else commit(d.old);
    }
    refresh();
    return;
  }
  if (
    e.button !== 0 ||
    !start ||
    space ||
    dist(start, pos(e)) > 4 ||
    !box.contains(e.target)
  )
    return;
  start = null;
  click(world(pos(e)), e);
});
box.addEventListener("dblclick", (e) => {
  e.preventDefault();
  if (active === "l") return finish();
  if (active !== "v") return;
  let h = find(world(pos(e)), true),
    t = h.t;
  if (!t) return;
  edit(() => {
    free(t);
    let a = line(t),
      start = dist(a[0], h.pt) * scale() < 10;
    if (start || dist(a.at(-1), h.pt) * scale() < 10) {
      mode("l");
      let pt = start ? a[0] : a.at(-1);
      draft = [pt];
      first = {
        t,
        start,
        extend: true,
        delta: add(start ? t.p[0] : t.p.at(-1), pt, -1),
      };
      return;
    }
    let r = nearest(t.p, h.pt);
    if (r.gap * scale() > 10) throw Error("请先恢复为折线");
    let pts = clone(t.p);
    pts.splice(r.i, 0, r.pt);
    setPoints(t, pts);
    node = r.i;
    sel = t.id;
  });
});
box.oncontextmenu = (e) => {
  e.preventDefault();
  if (active === "l" || active === "m") finish();
};
function resizePad(a, L, anchor) {
  let old = len(a),
    x = anchor === "起点" ? 0 : anchor === "终点" ? old - L : (old - L) / 2;
  if (L < 1 || L > 20000) throw Error("长度需在 1–20000 m 之间");
  return Array.from({ length: 101 }, (_, i) => at(a, x + (L * i) / 100));
}
const btn = (id, text, cls = "") =>
    '<button id="' + esc(id) + '" class="' + cls + '">' + text + "</button>",
  row = (...a) => '<div class="row">' + a.join("") + "</div>",
  field = (l, content) => '<label class="field">' + l + content + "</label>",
  input = (id, l, v, type = "number") =>
    field(
      l,
      '<input id="' +
        id +
        '" type="' +
        type +
        '" ' +
        (type === "checkbox"
          ? v
            ? "checked"
            : ""
          : 'value="' + esc(v) + '"') +
        ">",
    ),
  select = (id, l, items, v) =>
    field(
      l,
      '<select id="' +
        id +
        '">' +
        Object.entries(items)
          .map(
            ([k, name]) =>
              '<option value="' +
              esc(k) +
              '" ' +
              (String(v) === k ? "selected" : "") +
              ">" +
              esc(name) +
              "</option>",
          )
          .join("") +
        "</select>",
    ),
  choices = (a) => Object.fromEntries(a.map((v) => [v, v])),
  on = (id, fn) => {
    if (el(id)) el(id).onclick = fn;
  },
  change = (id, fn) => {
    if (el(id))
      el(id).onchange = (e) =>
        fn(
          e.target.type === "checkbox"
            ? e.target.checked
            : e.target.type === "number"
              ? +e.target.value
              : e.target.value,
        );
  };
function fly(t) {
  sel = t.id;
  node = -1;
  map.easeTo({
    center: lng(t.pt || at(line(t), len(line(t)) / 2)),
    zoom: Math.max(map.getZoom(), 16),
  });
  refresh();
}
function fit() {
  let b = new maplibregl.LngLatBounds();
  for (let t of p.tracks) for (let a of t.p) b.extend(lng(a));
  if (!b.isEmpty()) map.fitBounds(b, { padding: 52, maxZoom: 19 });
}
function left() {
  const tabs = ["对象", "图层", "书签", "检查"];
  el("tabs").innerHTML = tabs
    .map((v, i) => btn("tab" + i, v, i === tab ? "active" : ""))
    .join("");
  tabs.forEach((v, i) =>
    on("tab" + i, () => {
      tab = i;
      left();
      paint();
    }),
  );
  let html = "",
    list = el("list"),
    q = el("search").value.toLowerCase();
  if (!tab) {
    for (let [title, items, ic] of [
      ["车站与站场", p.yards, "building-2"],
      ["轨道与连接", p.tracks, "route"],
      ["站台", p.pads, "panel-top"],
    ]) {
      let a = items.filter((t) => t.name.toLowerCase().includes(q));
      html +=
        "<h3>" +
        title +
        " · " +
        a.length +
        "</h3>" +
        a
          .map((t) =>
            btn(
              "item" + t.id,
              icon(ic) +
                "<span>" +
                esc(t.name) +
                "</span><small>" +
                floor(level(t)) +
                "</small>",
              "item " + (t.id === sel ? "active" : ""),
            ),
          )
          .join("");
    }
    list.innerHTML = html;
    for (let t of all()) {
      let i = el("item" + t.id);
      if (i) {
        i.onclick = () => {
          mode("v");
          sel = t.id;
          z = level(t);
          refresh();
        };
        i.ondblclick = () => fly(t);
      }
    }
  } else if (tab === 1) {
    list.innerHTML =
      select("base", "地图", choices(Object.keys(sources)), p.base) +
      (p.base === "自定义 XYZ" ? input("url", "XYZ", p.url, "text") : "") +
      input("opacity", "不透明度", p.opacity, "range") +
      input("light", "亮度", p.light || 100, "range") +
      input("gray", "灰度", p.gray, "checkbox") +
      input("color", "背景", p.color || "#e7edea", "color") +
      "<hr>" +
      select(
        "vis",
        "高度",
        { 0: "突出当前层", 1: "全部显示", 2: "仅当前层" },
        visibility,
      ) +
      ["轨道", "连接线", "站台", "车站", "站名", "编号", "参考线"]
        .map((v, i) => input("vis" + i, v, !hidden(v), "checkbox"))
        .join("");
    for (let id of ["base", "url", "opacity", "gray", "color", "light"])
      change(id, (v) => {
        p[id] = v;
        map.setStyle(style());
        changed();
        left();
      });
    change("vis", (v) => {
      visibility = +v;
      refresh();
    });
    ["轨道", "连接线", "站台", "车站", "站名", "编号", "参考线"].forEach(
      (v, i) =>
        change("vis" + i, (b) => {
          p.hidden = b ? p.hidden.filter((x) => x !== v) : [...p.hidden, v];
          changed();
          draw();
        }),
    );
  } else if (tab === 2) {
    list.innerHTML =
      btn("mark", "＋ 保存当前视图", "primary") +
      p.marks
        .map((m, i) => row(btn("go" + i, esc(m.name)), btn("rm" + i, "×")))
        .join("");
    on("mark", () => {
      let name = prompt("书签名称");
      if (name)
        edit(() =>
          p.marks.push({ name, view: view(), z, hidden: clone(p.hidden) }),
        );
    });
    p.marks.forEach((m, i) => {
      on("go" + i, () => {
        z = m.z;
        p.hidden = clone(m.hidden);
        jump(m.view);
        refresh();
      });
      on("rm" + i, () => edit(() => p.marks.splice(i, 1)));
    });
  } else {
    let issues = [];
    for (let t of p.tracks) {
      let l = line(t);
      for (let a of [l[0], l.at(-1)])
        if (
          !p.tracks.some(
            (v) => v !== t && v.z === t.z && nearest(line(v), a).gap < 0.05,
          )
        )
          issues.push([t, a]);
    }
    list.innerHTML =
      "<h3>开放端点 · " +
      issues.length +
      "</h3><p>终点线可保留开放端点。仅检查同层几何距离。</p>" +
      issues.map(([t], i) => btn("issue" + i, esc(t.name))).join("");
    issues.forEach(([t, a], i) =>
      on("issue" + i, () => {
        fly(t);
        map.easeTo({ center: lng(a), zoom: 19 });
      }),
    );
  }
}
function right() {
  let t = selected(),
    a = $("article"),
    html = "<h2>" + tools[active][1] + "</h2>",
    opt = (id, l, type) => input(id, l, option[id], type);
  if (t) {
    let trackObj = isTrack(t),
      pad = isPad(t),
      y = isYard(t);
    html =
      "<h2>" +
      (y ? "站场" : pad ? "站台" : t.links ? "连接设施" : "轨道") +
      "</h2>" +
      input("nameEdit", "名称", t.name, "text");
    if (!y)
      html +=
        '<div class="box">实际长度 <b>' +
        fmt(len(pad ? t.p : line(t))) +
        "</b></div>";
    if (trackObj) {
      html += select(
        "height",
        "高度层",
        Object.fromEntries(levels.map((i) => [i, floor(i)])),
        t.z,
      );
      if (t.end != null) html += btn("flat", "取消过渡至 " + floor(t.end));
      if (t.breaks) html += btn("relink", "允许断点连接");
      if (t.number) html += input("number", "股道编号", t.number, "text");
      if (locked(t)) html += "<p>设施关联中 · 先移除连接或站台再调整线形。</p>";
      else {
        if (node >= 0 && node < t.p.length) {
          html += "<h3>控制点 " + (node + 1) + "</h3>";
          if (node > 0 && node < t.p.length - 1)
            html +=
              input("radius", "半径 m", t.p[node][2] || 0) +
              row(btn("round", "应用半径"), btn("unround", "恢复折线"));
          if (t.p.length > 2) html += btn("removePt", "删除控制点");
        }
        html +=
          row(btn("parallel", "平行扩建"), btn("station", "建站")) +
          (t.g ? btn("detach", "解除平行关联") : "") +
          "<p>双击直线插点，双击端点延长。Alt 拖动折点调整半径。</p>";
      }
      if (t.links?.length === 2) html += btn("cross", "增加反向交叉渡线");
      if (t.feed) html += btn("unfeed", "断开两端分支连接");
    } else if (pad)
      html +=
        input("plen", "长度 m", len(t.p).toFixed(2)) +
        input("pwidth", "宽度 m", t.width) +
        select(
          "anchor",
          "固定位置",
          choices(["起点", "终点", "中心"]),
          "起点",
        ) +
        btn("resize", "应用尺寸", "primary") +
        "<p>拖动任一端改变长度。停车位置随站台中心更新。</p><h3>站台面关联股道</h3>" +
        t.faces.map((id) => btn("face" + id, esc(obj(id)?.name))).join("");
    else {
      let yards = p.yards.filter((o) => o.station === t.station);
      html +=
        "<h3>同站站场 · " +
        yards.length +
        "</h3>" +
        yards.map((o) => btn("yard" + o.id, esc(o.name))).join("") +
        btn("newyard", "＋ 增加站场") +
        "<h3>股道及站台</h3>" +
        all()
          .filter((o) => o.yard === t.id)
          .map((o) => btn("child" + o.id, esc(o.name)))
          .join("") +
        row(btn("addpad", "添加站台"), btn("addtrack", "添加股道"));
      if (yards.length > 1) html += btn("splitstation", "拆分为独立车站");
    }
    html += row(
      btn("locate", "定位"),
      btn("remove", y ? "拆除站场" : "删除", "danger"),
    );
  } else if (active === "v") {
    html =
      '<h2>项目概览</h2><div class="box"><small>轨道总长度</small><div class="big">' +
      fmt(p.tracks.reduce((s, t) => s + len(line(t)), 0)) +
      "</div></div>" +
      [
        ["轨道", p.tracks.length],
        ["车站", new Set(p.yards.map((y) => y.station)).size],
        ["站场", p.yards.length],
        ["站台", p.pads.length],
        ["分支及渡线", p.tracks.filter((t) => t.links || t.feed).length],
      ]
        .map(([l, n]) => field(l, "<b>" + n + "</b>"))
        .join("") +
      "<hr>" +
      btn("draw", "绘制轨道　L", "primary") +
      btn("station", "沿线设置车站　B") +
      btn("fit", "查看完整路网") +
      "<h3>编辑提示</h3><p>先画轨道，再布置车站。滚轮缩放，中键平移，右键拖动旋转地图。按 Tab 收起面板。</p>";
  } else {
    html += "<p>" + tools[active][2] + "</p>";
    if (["l", "p"].includes(active))
      html +=
        select("count", "新增轨道", choices([1, 2, 3, 4]), option.count) +
        opt("gap", "线间距 m") +
        (active === "p"
          ? select(
              "side",
              "扩建方向",
              { "-1": "左侧", 1: "右侧", 0: "左右交替" },
              option.side,
            )
          : input("precise", "长度 m", 500) +
            input("bearing", "方位角 °", 90) +
            btn("append", "从上一点精确延伸") +
            btn("finish", "结束绘制", "primary"));
    if (active === "b")
      html +=
        opt("name", "站场名称", "text") +
        select(
          "stationId",
          "所属车站",
          {
            "": "新建车站",
            ...Object.fromEntries(p.yards.map((t) => [t.station, t.name])),
          },
          option.station,
        ) +
        select(
          "tpl",
          "预设",
          Object.fromEntries(
            Object.entries({ ...templates, ...p.custom }).map(([n, v]) => [
              v,
              n,
            ]),
          ),
          option.layout,
        ) +
        opt("layout", "横断面", "text") +
        "<small>T 轨道 · P 站台</small>" +
        row(btn("mirror", "镜像"), btn("custom", "保存模板")) +
        select(
          "align",
          "布局基准",
          { "-1": "左轨", 0: "居中", 1: "右轨" },
          option.align,
        ) +
        opt("connect", "自动连接", "checkbox");
    if (["a", "b"].includes(active))
      html += opt("length", "长度 m") + opt("width", "宽度 m");
    if (active === "e")
      html += select(
        "end",
        "终点层",
        Object.fromEntries(levels.map((i) => [i, floor(i)])),
        option.end,
      );
    if (active === "t")
      html +=
        "<p>按选点测试无需折返的物理通路。高亮经过的整条轨道，不校验运营规则。</p>";
    if (active === "m") html += btn("clear", "清空测量");
  }
  a.innerHTML = html;
  for (let k of Object.keys(option))
    change(k, (v) => {
      if (
        ["length", "width", "gap", "count"].includes(k) &&
        !(+v > 0 && +v < 20001)
      ) {
        msg("请输入有效正数");
        right();
        return;
      }
      option[k] = ["align", "end", "count", "side"].includes(k) ? +v : v;
    });
  change("stationId", (v) => (option.station = v));
  change("tpl", (v) => {
    option.layout = v;
    right();
  });
  on("mirror", () => {
    option.layout = [...option.layout].reverse().join("");
    right();
  });
  on("custom", () => {
    let name = prompt("模板名称");
    if (name) edit(() => (p.custom[name] = option.layout));
  });
  on("finish", finish);
  on("clear", () => mode("m"));
  on("append", () => {
    if (!draft.length) return msg("请先放置起点");
    let r = (+el("bearing").value * Math.PI) / 180;
    draft.push(
      add(draft.at(-1), [Math.sin(r), -Math.cos(r)], +el("precise").value),
    );
    draw();
  });
  on("draw", () => mode("l"));
  on("station", () => {
    option.station = "";
    mode("b");
  });
  on("fit", fit);
  if (!t) return;
  on("locate", () => fly(t));
  on("remove", () => remove(t));
  change("nameEdit", (v) => edit(() => (t.name = v)));
  change("number", (v) => edit(() => (t.number = v)));
  change("height", (v) =>
    edit(() => {
      free(t);
      t.z = +v;
      z = t.z;
    }),
  );
  on("relink", () =>
    edit(() => {
      let ends = t.breaks;
      for (let v of p.tracks)
        if (
          v.breaks &&
          v.breaks.some((i) =>
            ends.some((j) => dist(line(v).at(-i), line(t).at(-j)) < 0.01),
          )
        )
          delete v.breaks;
    }),
  );
  on("flat", () => edit(() => delete t.end));
  on("parallel", () => mode("p"));
  on("detach", () =>
    edit(() => {
      delete t.g;
    }),
  );
  on("removePt", () =>
    edit(() => {
      let a = clone(t.p);
      a.splice(node, 1);
      setPoints(t, a);
      node = -1;
    }),
  );
  for (let k of ["round", "unround"])
    on(k, () =>
      edit(() => {
        let a = clone(t.p);
        a[node][2] = k === "round" ? Math.max(0, +el("radius").value) : 0;
        setPoints(t, a);
      }),
    );
  on("resize", () =>
    edit(() => {
      let w = +el("pwidth").value;
      if (w <= 0) throw Error("宽度需要为正值");
      t.width = w;
      t.p = resizePad(t.p, +el("plen").value, el("anchor").value);
    }),
  );
  on("newyard", () => {
    option.station = t.station;
    mode("b");
  });
  on("splitstation", () => edit(() => (t.station = uid())));
  on("addpad", () => mode("a"));
  on("addtrack", () => mode("p"));
  for (let o of all())
    for (let prefix of ["yard", "child", "face"])
      on(prefix + o.id, () => fly(o));
  on("unfeed", () => edit(() => delete t.feed));
  on("cross", () =>
    edit(() => {
      let [a, b] = t.links.map(obj);
      join(
        { ...nearest(line(a), t.p.at(-1)), t: a },
        { ...nearest(line(b), t.p[0]), t: b },
        "反向渡线",
      );
    }),
  );
}
function refresh() {
  el("title").value = p.name;
  el("mode").textContent = tools[active][1];
  el("hint").textContent = tools[active][2];
  box.style.cursor = active === "v" ? "default" : "crosshair";
  for (let k in tools) el("tool" + k).classList.toggle("active", active === k);
  levels.forEach((i) => el("z" + i).classList.toggle("active", z === i));
  el("info").textContent =
    floor(z) + "　·　" + ["突出当前层", "全部高度", "仅当前层"][visibility];
  el("undo").disabled = !history.length && !draft.length;
  el("redo").disabled = !future.length;
  el("snap").classList.toggle("active", !p.noSnap);
  left();
  right();
  paint();
  draw();
}
function download(name, data, type = "application/octet-stream") {
  let a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
function archive() {
  p.view = view();
  download(
    p.name + ".railmap",
    zipSync({ "project.json": strToU8(JSON.stringify(p)) }),
  );
}
function geo() {
  let features = all().map((t) => ({
    type: "Feature",
    properties: { id: t.id, name: t.name, z: level(t) },
    geometry: t.pt
      ? { type: "Point", coordinates: lng(t.pt) }
      : t.width
        ? {
            type: "Polygon",
            coordinates: [[...polygon(t), polygon(t)[0]].map(lng)],
          }
        : { type: "LineString", coordinates: line(t).map(lng) },
  }));
  download(
    p.name + ".geojson",
    JSON.stringify({ type: "FeatureCollection", features }),
    "application/geo+json",
  );
}
const dialog = $("dialog");
function show(title, html) {
  dialog.innerHTML =
    btn("close", "×", "close") + "<h2>" + title + "</h2>" + html;
  if (!dialog.open) dialog.showModal();
  on("close", () => dialog.close());
}
function jump(v) {
  map.jumpTo({ center: v.slice(0, 2), zoom: v[2], bearing: v[3] });
}
async function openProject(o) {
  await save();
  p = o;
  history = [];
  future = [];
  option.station = "";
  z = tab = 0;
  dialog.close();
  map.setStyle(style());
  jump(p.view);
  mode("v");
  timerPending = false;
  await save();
}
async function projects() {
  await save();
  let data = await entries(),
    items = data.filter(([k]) => k.startsWith("p:")).map(([, v]) => v),
    snaps = data
      .filter(([k]) => k.startsWith("snap:" + p.id + ":"))
      .map(([, v]) => v)
      .sort((a, b) => b.time - a.time);
  show(
    "项目管理",
    row(
      btn("new", "＋ 新建", "primary"),
      btn("copy", "另存为"),
      btn("load", "导入项目 / GeoJSON"),
    ) +
      row(
        btn("archive", "RailMap"),
        btn("geo", "GeoJSON"),
        btn("csv", "CSV"),
        btn("png", "PNG"),
      ) +
      "<h3>本机项目</h3>" +
      items
        .map((o, i) =>
          row(
            btn("open" + i, esc(o.name), o.id === p.id ? "active" : ""),
            o.id === p.id ? "" : btn("del" + i, "删除", "danger"),
          ),
        )
        .join("") +
      "<p>保存在当前浏览器内。清理网站数据前请导出 .railmap 备份。</p><h3>恢复快照</h3>" +
      snaps
        .map((o, i) => btn("restore" + i, new Date(o.time).toLocaleString()))
        .join(""),
  );
  items.forEach((o, i) => {
    on("open" + i, () => openProject(o));
    on("del" + i, async () => {
      if (confirm("删除本地项目？")) {
        await del("p:" + o.id);
        for (let [k] of data)
          if (k.startsWith("snap:" + o.id + ":")) await del(k);
        projects();
      }
    });
  });
  snaps.forEach((o, i) =>
    on("restore" + i, () =>
      openProject({ ...o.p, id: uid(), name: o.p.name + " 恢复" }),
    ),
  );
  for (let id of ["new", "copy"])
    on(id, () => {
      let name = prompt("项目名称", id === "new" ? "新铁路" : p.name + " 副本");
      if (name)
        openProject({
          ...(id === "new"
            ? { ...fresh(), origin: view().slice(0, 2), view: view() }
            : clone(p)),
          name,
          id: uid(),
        });
    });
  on("load", () => el("file").click());
  on("archive", archive);
  on("geo", geo);
  on("csv", () =>
    download(
      p.name + ".csv",
      "\ufeff编号,名称,高度层,长度m\n" +
        all()
          .map((t) =>
            [t.id, t.name, level(t), t.p ? len(line(t)).toFixed(2) : ""]
              .map(
                (x) =>
                  '"' +
                  String(x)
                    .replace(/^[=+@-]/, "'$&")
                    .replaceAll('"', '""') +
                  '"',
              )
              .join(","),
          )
          .join("\n"),
      "text/csv",
    ),
  );
  on("png", () => {
    let out = document.createElement("canvas");
    out.width = canvas.width;
    out.height = canvas.height;
    let c = out.getContext("2d");
    c.drawImage(map.getCanvas(), 0, 0, out.width, out.height);
    c.drawImage(canvas, 0, 0);
    c.fillStyle = "white";
    c.fillRect(0, out.height - 26, 390, 26);
    c.fillStyle = "#234";
    c.font = "14px sans-serif";
    c.fillText(
      "RailMapBuilder · © OpenStreetMap contributors · © CARTO",
      5,
      out.height - 7,
    );
    out.toBlob((b) => download(p.name + ".png", b, "image/png"));
  });
}
el("file").onchange = async (e) => {
  let file = e.target.files[0];
  if (!file) return;
  e.target.value = "";
  try {
    let o = file.name.endsWith(".railmap")
      ? JSON.parse(
          strFromU8(
            unzipSync(new Uint8Array(await file.arrayBuffer()), {
              filter: (f) =>
                f.name === "project.json" && f.originalSize < 50000000,
            })["project.json"],
          ),
        )
      : JSON.parse(await file.text());
    if (o.type === "FeatureCollection") {
      let refs = o.features.flatMap((f) =>
        f.geometry?.type === "LineString"
          ? [f.geometry.coordinates.map(xy)]
          : [],
      );
      if (!refs.length) throw Error("未找到 LineString");
      edit(() => p.refs.push(...refs));
      dialog.close();
      msg("已导入参考线 " + refs.length);
      return;
    }
    if (
      o.version !== 1 ||
      !Array.isArray(o.tracks) ||
      !o.pads ||
      !o.yards ||
      !o.view ||
      !o.origin ||
      !o.hidden ||
      !o.marks ||
      !o.refs
    )
      throw Error("项目格式不兼容");
    for (let t of o.tracks)
      if (!Number.isFinite(len(line(t)))) throw Error("无效坐标");
    for (let t of [...o.tracks, ...o.pads, ...o.yards])
      if (
        !/^[a-zA-Z0-9-]+$/.test(t.id) ||
        typeof t.name !== "string" ||
        !levels.includes(t.z ?? 0)
      )
        throw Error("无效对象");
    if (o.base === "自定义 XYZ") {
      o.base = "纯色";
      delete o.url;
    }
    await openProject({ ...o, id: uid(), name: o.name + " 导入" });
  } catch (ex) {
    alert("导入失败：" + ex.message);
  }
};
$("nav").innerHTML = Object.entries(tools)
  .map(
    ([k, [ic, n]]) =>
      '<button id="tool' +
      k +
      '" title="' +
      n +
      " (" +
      k.toUpperCase() +
      ')">' +
      icon(ic) +
      "</button>",
  )
  .join("");
for (let k in tools)
  on("tool" + k, () => {
    if (k === "b") option.station = "";
    mode(k);
  });
el("levels").innerHTML = levels
  .map((v) => btn("z" + v, v > 0 ? "+" + v : v))
  .join("");
for (let v of levels)
  on("z" + v, () => {
    z = v;
    mode(active);
  });
el("controls").innerHTML =
  btn("in", icon("plus")) +
  btn("out", icon("minus")) +
  btn("north", icon("compass")) +
  btn("bounds", icon("scan"));
on("in", () => map.zoomIn());
on("out", () => map.zoomOut());
on("north", () => map.resetNorth());
on("bounds", fit);
for (let [id, ic, fn] of [
  ["undo", "undo-2", () => back()],
  ["redo", "redo-2", () => back(true)],
  [
    "theme",
    "moon",
    () => (localStorage.dark = document.body.classList.toggle("dark")),
  ],
  [
    "save",
    "save",
    () => {
      timerPending = false;
      save();
    },
  ],
  [
    "help",
    "circle-help",
    () =>
      show(
        "操作指南",
        "<p>从项目菜单新建空白地图。左侧图层可切换底图，右上角数字选择高度层。Tab 收起面板。</p>" +
          Object.entries(tools)
            .map(
              ([k, [, n, h]]) =>
                "<p><b>" + k.toUpperCase() + "　" + n + "</b>　" + h + "</p>",
            )
            .join("") +
          "<p>Ctrl Z / Y 撤销与重做 · Ctrl S 保存 · Ctrl Shift S 导出 · Esc 返回选择</p>",
      ),
  ],
]) {
  el(id).innerHTML = icon(ic);
  on(id, fn);
}
document.body.classList.toggle("dark", localStorage.dark === "true");
on("project", projects);
on("export", archive);
on("snap", () => {
  p.noSnap = !p.noSnap;
  changed();
  refresh();
});
change("title", (v) => edit(() => (p.name = v || "未命名")));
el("search").oninput = () => {
  tab = 0;
  left();
  paint();
};
el("search").onkeydown = (e) => {
  if (e.key !== "Enter") return;
  let q = e.target.value.trim(),
    a = q.split(/[,， ]+/).map(Number);
  if (a.length === 2 && Math.abs(a[0]) < 85 && Math.abs(a[1]) <= 180)
    map.flyTo({ center: a.reverse(), zoom: 15 });
  else {
    let t = all().find((t) => t.name.includes(q));
    if (t) fly(t);
    else msg("可搜索项目对象或输入纬度, 经度");
  }
  e.target.blur();
};
window.onkeydown = (e) => {
  if (dialog.open || ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName))
    return;
  let k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (["s", "z", "y"].includes(k)) {
      e.preventDefault();
      if (k === "s") e.shiftKey ? archive() : el("save").click();
      else back(k === "y" || e.shiftKey);
    }
    return;
  }
  if (k in tools) el("tool" + k).click();
  if (k === "escape") mode("v");
  if (k === "enter" && active === "l") finish();
  if (k === "backspace") {
    draft.pop();
    draw();
  }
  if (k === "delete") remove(selected());
  if (k === "f")
    active === "b"
      ? el("mirror").click()
      : selected()
        ? fly(selected())
        : fit();
  if (k === "home") fit();
  if (k === "n") map.resetNorth();
  if (k === "tab") {
    e.preventDefault();
    document.body.classList.toggle("hide");
    map.resize();
  }
  if (k === " ") space = true;
  if (["pageup", "pagedown", "0"].includes(k)) {
    e.preventDefault();
    z = k === "0" ? 0 : clamp(z + (k === "pageup" ? 1 : -1), -6, 5);
    mode(active);
  }
};
window.onkeyup = (e) => {
  if (e.key === " ") space = false;
};
refresh();
timerPending = false;
save();
