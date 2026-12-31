const test = require("node:test");
const assert = require("node:assert/strict");
const { BASE_STATS, createGame, addPlayer, applyItem, setInput, tick, open, visible } = require("../game");

test("generated dungeon is enclosed and player spawns in open space", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  assert.ok(open(game.map, player.x, player.y));
  assert.ok(game.map[0].every(Boolean));
  assert.ok(game.map.at(-1).every(Boolean));
  assert.ok(game.map.every(row => row[0] && row.at(-1)));
  assert.equal(game.wave, 1);
  assert.equal(game.enemies.length, 6);
});

test("relics stack stats and healing respects maximum health", () => {
  const player = addPlayer(createGame(), "1", "Scout");
  applyItem(player, "boots"); applyItem(player, "boots"); applyItem(player, "coil");
  applyItem(player, "heart"); applyItem(player, "lens");
  assert.ok(Math.abs(player.stats.speed - BASE_STATS.speed * 1.18 ** 2) < 1e-10);
  assert.equal(player.stats.fireRate, BASE_STATS.fireRate * 1.2);
  assert.equal(player.stats.damage, 33);
  assert.equal(player.health, 125);
  player.health = 120; applyItem(player, "tonic");
  assert.equal(player.health, 125);
  assert.equal(player.inventory.boots, 2);
});

test("input is normalized, movement is blocked by walls, and invalid angles are ignored", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  setInput(player, { angle: Math.PI, forward: true });
  for (let i = 0; i < 100; i++) tick(game, 1 / 30);
  assert.ok(player.x >= 1.2);
  setInput(player, { angle: NaN, forward: "true" });
  assert.equal(player.angle, Math.PI);
  assert.equal(player.input.forward, false);
});

test("shooting damages visible enemies and awards kills", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.map[1][2] = 0;
  game.enemies = [{ id: 1, x: 2.5, y: 1.5, health: 25, cooldown: 0, wander: 0 }];
  assert.ok(visible(game.map, 1.5, 1.5, 2.5, 1.5));
  setInput(player, { angle: 0, shoot: true });
  tick(game, 1 / 30);
  assert.equal(game.enemies.length, 0);
  assert.equal(player.kills, 1);
});

test("walking over an item collects it and empty waves advance", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.items = [{ id: 100, x: player.x, y: player.y, type: "heart" }];
  game.enemies = [];
  tick(game, 1);
  assert.equal(player.stats.maxHealth, 125);
  assert.equal(game.items.length, 0);
  for (let i = 0; i < 5; i++) tick(game, 1);
  assert.equal(game.wave, 2);
  assert.equal(game.enemies.length, 8);
});
