import test from "node:test";
import assert from "node:assert/strict";
import {
  at,
  curve,
  dist,
  len,
  nearest,
  offset,
  templates,
  track,
  uid,
  yard,
} from "./geometry.js";
test("tangent quarter circle preserves exact endpoints and rejects overlap", () => {
  const p = curve([
    [0, 0],
    [100, 0, 50],
    [100, 100],
  ]);
  assert.ok(Math.abs(len(p) - 100 - 25 * Math.PI) < 0.02);
  assert.ok(dist(p[1], [50, 0]) < 1e-6);
  assert.throws(() =>
    curve([
      [0, 0],
      [100, 0, 70],
      [100, 100, 70],
      [200, 100],
    ]),
  );
});
test("parallel offsets and projection", () => {
  const p = offset(
    [
      [0, 0],
      [100, 0],
      [100, 100],
    ],
    5,
  );
  assert.deepEqual(p, [
    [0, 5],
    [95, 5],
    [95, 100],
  ]);
  assert.deepEqual(at(p, 20), [20, 5]);
  assert.equal(nearest(p, [20, 11]).s, 20);
});
for (let [name, layout] of Object.entries(templates))
  test(name, () => {
    let g = uid(),
      a = track(
        [
          [-1000, 0],
          [0, 0, 700],
          [1200, 300],
        ],
        "main",
        0,
        { g, d: -2.5 },
      ),
      b = { ...a, id: uid(), d: 2.5 };
    let y = yard({ ...a, members: [a, b] }, 1000, layout, 250, 9, name);
    assert.equal(y.tracks.length, layout.split("T").length - 1);
    assert.equal(y.pads.length, layout.split("P").length - 1);
    assert.ok(
      y.pads.every(
        (t) =>
          t.faces.length > 0 &&
          t.faces.every((id) => y.tracks.some((v) => v.id === id)),
      ),
    );
    assert.deepEqual(y.old[0], a);
    assert.ok(y.tracks.every((t) => len(t.p) > 200));
  });
import { isolate } from "./geometry.js";
test("separate construction areas keep approaches available", () => {
  let t = track(
    [
      [0, 0],
      [4000, 0],
    ],
    "T",
  );
  let { tails, local, s } = isolate([t], 1200, 300, "PTTTTP", 10);
  let y = yard({ ...local[0], members: local }, s, "PTTTTP", 300, 10, "A");
  assert.equal(tails.length, 2);
  assert.equal(y.old[0].id, t.id);
  assert.ok(dist(tails[0].p.at(-1), y.tracks[1].p[0]) < 0.001);
  let second = isolate([tails[1]], 950, 300, "PTTP", 8);
  assert.equal(
    yard(second.local[0], second.s, "PTTP", 300, 8, "B").pads.length,
    2,
  );
});
import { route, crossing } from "./topology.js";
test("switch permits facing movements and excludes branch-to-branch reversing", () => {
  let t = track(
      [
        [0, 0],
        [100, 0],
      ],
      "T",
    ),
    b = track(
      [
        [50, 0],
        [55, 0],
        [80, 40],
      ],
      "B",
      0,
      { links: [t.id] },
    );
  let start = { t, s: 10 },
    end = { t, s: 90 },
    branch = { t: b, s: 20 };
  assert.equal(route([t, b], start, branch).length, 2);
  assert.equal(route([t, b], branch, start).length, 2);
  assert.equal(route([t, b], end, branch).length, 0);
});
test("same-plane diamond only connects when slip configured", () => {
  let a = track(
      [
        [0, 0],
        [100, 0],
      ],
      "T",
    ),
    b = track(
      [
        [0, -50],
        [100, 50],
      ],
      "B",
    );
  let c = crossing([a, b], [50, 0], 3),
    x = { t: a, s: 20 },
    y = { t: b, s: 100 };
  assert.deepEqual(route([a, b], x, y, [c]), []);
  assert.equal(route([a, b], x, y, [{ ...c, kind: 3 }]).length, 2);
  b.z = 1;
  assert.deepEqual(route([a, b], x, y, [{ ...c, kind: 3 }]), []);
});
