const test = require("node:test");
const assert = require("node:assert/strict");
const { createEnemyModel } = require("../public/enemy-models");

test("enemy models have valid, three-dimensional surfaces and moving limbs", () => {
  for (const type of ["sprout", "cloud", "brute", "miniboss", "boss"]) for (const simplified of [false, true]) {
    const { vertices, faces } = createEnemyModel(type, simplified);
    for (const axis of ["x", "y", "z"]) {
      const values = vertices.map(vertex => vertex[axis]);
      assert.ok(values.every(Number.isFinite), `${type} has invalid ${axis} coordinates`);
      assert.ok(Math.max(...values) - Math.min(...values) > 0.1, `${type} has no ${axis} depth`);
    }
    assert.ok(vertices.some(vertex => vertex.part === "left"));
    assert.ok(vertices.some(vertex => vertex.part === "right"));
    assert.ok(faces.some(face => face.detail));
    for (const face of faces) {
      assert.ok(face.indices.every(index => Number.isInteger(index) && index >= 0 && index < vertices.length));
      assert.ok(Math.abs(Math.hypot(face.normal.x, face.normal.y, face.normal.z) - 1) < 1e-9);
    }
  }
});

test("unknown enemy model types fail explicitly", () => {
  assert.throws(() => createEnemyModel("unknown"), /Unknown enemy type/);
});

test("distant enemy models use fewer faces while retaining their parts", () => {
  for (const type of ["sprout", "cloud", "brute", "miniboss", "boss"]) {
    assert.ok(createEnemyModel(type, true).faces.length < createEnemyModel(type).faces.length);
  }
});
