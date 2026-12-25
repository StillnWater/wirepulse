import assert from "node:assert/strict";
import { it } from "node:test";
import { compileDiagram, layoutDiagram, parseDiagram } from "../src/index.js";

type Rect = { x: number; y: number; width: number; height: number };

// Use the actual SVG pill bounds (including the renderer's rounding).
function rects(svg: string, className: string): Rect[] {
  const pattern = new RegExp(
    `<rect x="(-?\\d+)" y="(-?\\d+)" width="(\\d+)" height="(\\d+)" rx="\\d+" class="${className}"`, "g"
  );
  return Array.from(svg.matchAll(pattern), ([, x, y, width, height]) => ({
    x: Number(x), y: Number(y), width: Number(width), height: Number(height),
  }));
}

function separate(a: Rect, b: Rect): boolean {
  return a.x + a.width + 2 <= b.x || b.x + b.width + 2 <= a.x ||
    a.y + a.height + 2 <= b.y || b.y + b.height + 2 <= a.y;
}

function verify(source: string, labelCount: number) {
  const { spec, errors } = parseDiagram(source);
  assert.deepEqual(errors, []);
  const layout = layoutDiagram(spec);
  const { svg, validation } = compileDiagram(source);
  assert.equal(validation.githubSafe, true);
  const cards = rects(svg, "wp-node-card");
  const labels = rects(svg, "wp-edge-label-bg");
  assert.equal(cards.length, layout.nodes.length);
  assert.equal(labels.length, labelCount);
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    assert.ok(label.x >= 0 && label.x + label.width <= layout.width);
    assert.ok(label.y >= layout.headerHeight && label.y + label.height <= layout.height);
    for (const card of cards) {
      assert.ok(separate(label, card), `label ${i} overlaps card: ${JSON.stringify({ label, card })}`);
    }
    for (const other of labels.slice(i + 1)) {
      assert.ok(separate(label, other), `label ${i} overlaps another label: ${JSON.stringify({ label, other })}`);
    }
  }
  return layout;
}

for (const curve of ["smooth", "ortho", "straight"]) {
  for (const mirrored of [false, true]) {
    it(`keeps ${curve} parallel reciprocal labels off cards in ${mirrored ? "left" : "right"} diagonal TB pairs`, () => {
      const source = `direction: TB
node n0
${mirrored ? "node n2\nnode n1" : "node n1\nnode n2"}
n0 -> n1
n0 -> n2 "publish event" curve=${curve}
n0 -> n2 "retry event" curve=${curve}
n2 -> n0 "acknowledge" curve=${curve}
`;
      const layout = verify(source, 3);
      const n0 = layout.nodes.find((n) => n.node.id === "n0")!;
      const n2 = layout.nodes.find((n) => n.node.id === "n2")!;
      assert.ok(n0.y < n2.y);
      assert.equal(n2.x < n0.x, mirrored);
    });
  }
}

it("avoids other cards with pinned diagonal pairs and multiple labels in both directions", () => {
  const source = `title: Diagonal pairs
direction: LR
node a "A" x=48 y=108
node b "B" x=280 y=236
node c "Another card" x=48 y=236
a -> b "request with a much longer label" curve=ortho
b -> a "response label" curve=straight
a -> b "retry" curve=smooth
b -> a "second response" curve=ortho
`;
  const layout = verify(source, 4);
  const [a, b, c] = layout.nodes;
  assert.deepEqual([b.x - a.x, b.y - a.y], [232, 128], "pinned pair geometry changed");
  assert.deepEqual([c.x - a.x, c.y - a.y], [0, 128], "other pinned card geometry changed");
});
