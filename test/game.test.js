const test = require("node:test");
const assert = require("node:assert/strict");
const { BASE_STATS, createGame: createLobbyGame, addPlayer, removePlayer, setReady, startRun, applyItem, collectReward, setInput, tick, open } = require("../game");
const { terrainHeight } = require("../public/terrain");

function createGame(random) {
  const game = createLobbyGame(random);
  game.phase = "playing";
  return game;
}

test("generated arena is open, enclosed, and has walkable varying terrain", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  assert.ok(open(game.map, player.x, player.y));
  assert.ok(game.map[0].every(Boolean));
  assert.ok(game.map.at(-1).every(Boolean));
  assert.ok(game.map.every(row => row[0] && row.at(-1)));
  assert.ok(game.map.slice(1, -1).every(row => row.slice(1, -1).every(cell => cell === 0)));
  const heights = game.terrain.flat();
  assert.ok(Math.max(...heights) - Math.min(...heights) > 1);
  for (let y = 0; y < game.terrain.length - 1; y++) for (let x = 0; x < game.terrain[y].length - 1; x++) {
    assert.ok(Math.abs(game.terrain[y][x] - game.terrain[y][x + 1]) < 0.4);
    assert.ok(Math.abs(game.terrain[y][x] - game.terrain[y + 1][x]) < 0.4);
  }
  assert.ok(Number.isFinite(terrainHeight(game.terrain, player.x, player.y)));
  assert.ok(Math.abs(game.terrain[2][2] - (game.terrain[1][1] + game.terrain[3][3]) / 2) < 0.001);
  assert.equal(game.map.length, 49);
  assert.equal(game.threat, 1);
  assert.equal(game.enemies.filter(enemy => enemy.type !== "miniboss").length, 6);
  assert.equal(game.enemies.filter(enemy => enemy.type === "miniboss").length, 3);
});

test("terrain height follows the same two triangles used for rendering", () => {
  const terrain = [[0, 2], [4, 10]];
  assert.equal(terrainHeight(terrain, 0.75, 0.25), 3.5);
  assert.equal(terrainHeight(terrain, 0.25, 0.75), 4.5);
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
  player.x = 1.5; player.y = 1.5;
  game.enemies = [];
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
  game.terrain.forEach(row => row.fill(0));
  game.enemies = [
    { id: 1, x: player.x + 0.4, y: player.y, health: 25, cooldown: 0 },
    { id: 2, x: player.x + 2, y: player.y, health: 25, cooldown: 0 }
  ];
  setInput(player, { angle: 0, shoot: true });
  tick(game, 1 / 30);
  assert.equal(game.enemies.length, 2);
  assert.equal(game.enemies[0].dead, true);
  assert.equal(game.enemies[0].hitSeq, 1);
  assert.equal(player.kills, 1);
  player.cooldown = 0;
  tick(game, 1 / 30);
  assert.equal(game.enemies[1].dead, true, "shots pass through defeated enemies");
  assert.equal(player.health, 100, "defeated enemies cannot attack");
  tick(game, 1);
  assert.equal(game.enemies.length, 0);
  assert.equal(player.kills, 2);
});

test("jumping rises and lands, and requires a new grounded press", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.enemies = [];
  const initialX = player.x;
  setInput(player, { jump: true, forward: true });
  tick(game, 1 / 30);
  assert.ok(player.z > 0);
  assert.notEqual(player.x, initialX);
  setInput(player, { jump: false });
  setInput(player, { jump: true });
  for (let i = 0; i < 30; i++) tick(game, 1 / 30);
  assert.equal(player.z, 0);
  tick(game, 1 / 30);
  assert.equal(player.z, 0, "holding jump must not repeatedly jump");
  setInput(player, { jump: false });
  setInput(player, { jump: true });
  tick(game, 1 / 30);
  assert.ok(player.z > 0);
});

test("pitch is validated and shooting follows vertical aim", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.terrain.forEach(row => row.fill(0));
  const enemy = { id: 1, x: player.x + 1, y: player.y, health: 100, cooldown: 0 };
  game.enemies = [enemy];
  setInput(player, { pitch: 10, shoot: true });
  assert.equal(player.pitch, 1.45);
  tick(game, 0);
  assert.equal(enemy.health, 100);
  setInput(player, { pitch: NaN, shoot: true });
  assert.equal(player.pitch, 1.45);
  player.cooldown = 0;
  setInput(player, { pitch: 0, shoot: true });
  tick(game, 0);
  assert.equal(enemy.health, 75);
  assert.equal(enemy.hitSeq, 1);
  player.z = 0.3;
  player.cooldown = 0;
  setInput(player, { pitch: -0.3, shoot: true });
  tick(game, 0);
  assert.equal(enemy.health, 50);
  assert.equal(enemy.hitSeq, 2);
});

test("enemies report when they are walking", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  const enemy = { id: 1, x: player.x + 3, y: player.y, health: 100, speed: 1, damage: 1, cooldown: 0 };
  game.enemies = [enemy];
  tick(game, 0.1);
  assert.equal(enemy.moving, true);
  enemy.x = player.x + 0.3;
  tick(game, 0.1);
  assert.equal(enemy.moving, false);
});

test("world does not spawn random ground items", () => {
  const game = createGame();
  assert.equal(game.items, undefined);
});

test("terrain blocks shots while a clear line of sight allows them", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.terrain.forEach(row => row.fill(0));
  const enemy = { id: 1, x: player.x + 4, y: player.y, health: 100, cooldown: 0 };
  game.enemies = [enemy];
  for (const row of game.terrain) row[Math.floor(player.x) + 2] = 3;
  setInput(player, { angle: 0, pitch: 0, shoot: true });
  tick(game, 0);
  assert.equal(enemy.health, 100);
  game.terrain.forEach(row => row.fill(0));
  player.cooldown = 0;
  tick(game, 0);
  assert.equal(enemy.health, 75);
});

test("aiming up a slope hits enemies at their terrain elevation", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.terrain.forEach(row => row.forEach((_, x) => { row[x] = x * 0.1; }));
  const enemy = { id: 1, x: player.x + 4, y: player.y, health: 100, cooldown: 0 };
  game.enemies = [enemy];
  setInput(player, { angle: 0, pitch: Math.atan(0.1), shoot: true });
  tick(game, 0);
  assert.equal(enemy.health, 75);
});

test("enemies increase in number and difficulty over time", () => {
  const game = createGame(() => 0.1);
  const player = addPlayer(game, "1", "Scout");
  player.health = 1e9;
  player.stats.maxHealth = 1e9;
  const initial = game.enemies[0];
  for (let i = 0; i < 60; i++) tick(game, 0.5);
  const firstPeriod = game.enemies.length;
  assert.equal(game.threat, 2);
  assert.ok(firstPeriod > 6);
  assert.ok(game.enemies.every(enemy => enemy.size && enemy.damage && enemy.maxHealth));
  for (let i = 0; i < 70; i++) tick(game, 0.5);
  assert.equal(game.threat, 3);
  const later = game.enemies.at(-1);
  assert.ok(later.maxHealth > initial.maxHealth);
  assert.ok(later.speed > initial.speed);
  assert.ok(game.enemies.length > firstPeriod);
});

test("enemy varieties have different sizes and damage", () => {
  const game = createGame(() => 0.1);
  addPlayer(game, "1", "Scout");
  game.enemies = [];
  game.enemyTimer = 4.5;
  tick(game, 0);
  game.random = () => 0.99;
  game.enemyTimer = 4.5;
  tick(game, 0);
  const sprout = game.enemies.find(enemy => enemy.type === "sprout");
  const brute = game.enemies.find(enemy => enemy.type === "brute");
  assert.ok(sprout && brute);
  assert.ok(brute.size > sprout.size);
  assert.ok(brute.damage > sprout.damage);
});

test("revives require a continuous nearby interaction and can be repeated", () => {
  const game = createGame(() => 0.1);
  const rescuer = addPlayer(game, "1", "Rescuer");
  const downed = addPlayer(game, "2", "Downed");
  game.enemies = [];
  downed.alive = false; downed.health = 0;
  downed.x = rescuer.x + 1;
  setInput(rescuer, { interact: true });
  tick(game, 2);
  assert.equal(downed.alive, false);
  assert.equal(rescuer.reviveProgress, 2);
  setInput(rescuer, {});
  tick(game, 0.1);
  assert.equal(rescuer.reviveProgress, 0);
  setInput(rescuer, { interact: true });
  downed.x = rescuer.x + 2;
  tick(game, 3);
  assert.equal(downed.alive, false);
  downed.x = rescuer.x + 1;
  tick(game, 3);
  assert.equal(downed.alive, true);
  assert.equal(downed.health, downed.stats.maxHealth / 2);
  assert.equal(downed.reviveSeq, 1);
  downed.alive = false; downed.health = 0;
  tick(game, 3);
  assert.equal(downed.alive, true);
  assert.equal(downed.reviveSeq, 2);
});

test("shrines charge once while occupied and reward the whole team", () => {
  const game = createGame(() => 0.1);
  const first = addPlayer(game, "1", "One");
  const second = addPlayer(game, "2", "Two");
  game.enemies = [];
  const shrine = game.shrines[0];
  first.x = shrine.x; first.y = shrine.y;
  second.x = shrine.x; second.y = shrine.y;
  tick(game, 6);
  assert.equal(shrine.charge, 6, "multiple players do not multiply charge speed");
  first.x += 5; second.x += 5;
  tick(game, 2);
  assert.equal(shrine.charge, 6);
  first.x = shrine.x;
  tick(game, 6);
  assert.equal(shrine.complete, true);
  assert.equal(first.inventory.boots, 1);
  assert.equal(second.inventory.boots, 1);
  tick(game, 12);
  assert.equal(first.inventory.boots, 1);
  assert.equal(second.inventory.boots, 1);
});

test("shrine charging pauses for cases and rewards downed teammates without reviving them", () => {
  const game = createGame(() => 0.1);
  const first = addPlayer(game, "1", "One");
  const second = addPlayer(game, "2", "Two");
  game.enemies = [];
  const shrine = game.shrines[0];
  first.x = shrine.x; first.y = shrine.y;
  second.alive = false; second.health = 0;
  tick(game, 6);
  game.elapsed = 179.9;
  tick(game, 0.2);
  assert.equal(game.phase, "case");
  assert.equal(shrine.active, false);
  tick(game, 10);
  assert.equal(shrine.charge, 6);
  collectReward(game, first);
  tick(game, 6);
  assert.equal(shrine.complete, true);
  assert.equal(second.inventory.boots, 1);
  assert.equal(second.alive, false);
  assert.equal(second.health, 0);
});

test("minibosses wait for nearby players and reward the team once", () => {
  const game = createGame(() => 0.1);
  const first = addPlayer(game, "1", "One");
  const second = addPlayer(game, "2", "Two");
  game.terrain.forEach(row => row.fill(0));
  const miniboss = game.enemies.find(enemy => enemy.type === "miniboss");
  game.enemies = [miniboss];
  const x = miniboss.x;
  tick(game, 1);
  assert.equal(miniboss.x, x);
  assert.equal(miniboss.awake, undefined);
  first.x = miniboss.x - 3; first.y = miniboss.y;
  second.x = first.x; second.y = first.y;
  tick(game, 0.1);
  assert.equal(miniboss.awake, true);
  miniboss.health = 1;
  setInput(first, { angle: 0, pitch: 0, shoot: true });
  tick(game, 0);
  assert.equal(miniboss.dead, true);
  assert.equal(game.phase, "playing");
  assert.equal(first.inventory.heart, 1);
  assert.equal(second.inventory.heart, 1);
  tick(game, 1);
  assert.equal(first.inventory.heart, 1);
});

test("maximum health rewards do not heal downed players", () => {
  const player = addPlayer(createGame(), "1", "Downed");
  player.alive = false; player.health = 0;
  applyItem(player, "heart");
  assert.equal(player.stats.maxHealth, 125);
  assert.equal(player.health, 0);
  assert.equal(player.alive, false);
});

test("miniboss slams warn before damaging nearby players", () => {
  const game = createGame(() => 0.1);
  const player = addPlayer(game, "1", "One");
  const miniboss = game.enemies.find(enemy => enemy.type === "miniboss");
  game.enemies = [miniboss];
  miniboss.x = player.x + 0.8; miniboss.y = player.y;
  tick(game, 0.1);
  assert.ok(miniboss.windup > 0);
  assert.equal(player.health, 100);
  tick(game, 0.9);
  assert.equal(player.health, 84);
});

test("cases pause everyone until rewards are collected or the remaining player disconnects", () => {
  const game = createGame(() => 0.1);
  const first = addPlayer(game, "1", "One");
  const second = addPlayer(game, "2", "Two");
  game.enemies = [];
  game.elapsed = 179.99;
  tick(game, 0.02);
  assert.equal(game.phase, "case");
  assert.equal(game.elapsed, 180);
  assert.ok(first.pendingReward && second.pendingReward);
  const x = first.x;
  setInput(first, { forward: true });
  tick(game, 10);
  assert.equal(first.x, x);
  assert.equal(game.elapsed, 180);
  collectReward(game, first);
  const rewards = Object.values(first.inventory).reduce((a, b) => a + b, 0);
  collectReward(game, first);
  assert.equal(Object.values(first.inventory).reduce((a, b) => a + b, 0), rewards);
  assert.equal(game.phase, "case");
  removePlayer(game, second.id);
  assert.equal(game.phase, "playing");
});

test("five timed cases lead to a boss and defeating it wins the run", () => {
  const game = createGame(() => 0.1);
  const player = addPlayer(game, "1", "Scout");
  game.enemies = [];
  for (let milestone = 1; milestone <= 5; milestone++) {
    game.elapsed = milestone * 180 - 0.01;
    tick(game, 0.02);
    assert.equal(game.phase, "case");
    collectReward(game, player);
  }
  assert.equal(game.phase, "boss");
  assert.equal(game.elapsed, 900);
  const boss = game.enemies.find(enemy => enemy.type === "boss");
  assert.ok(boss && boss.size > 4);
  game.terrain.forEach(row => row.fill(0));
  boss.x = player.x + 3; boss.y = player.y; boss.health = 1;
  setInput(player, { angle: 0, pitch: 0, shoot: true });
  tick(game, 0);
  assert.equal(game.phase, "victory");
  assert.ok(boss.dead);
  tick(game, 1);
  assert.equal(game.phase, "won");
});

test("ready room requires the host and all players, and the opening case pauses time", () => {
  const game = createLobbyGame(() => 0.1);
  const first = addPlayer(game, "1", "One");
  const second = addPlayer(game, "2", "Two");
  tick(game, 30);
  assert.equal(game.elapsed, 0);
  assert.equal(startRun(game, first.id), false);
  assert.equal(setReady(game, first.id, true), true);
  assert.equal(startRun(game, first.id), false);
  assert.equal(setReady(game, second.id, true), true);
  assert.equal(startRun(game, second.id), false);
  assert.equal(startRun(game, first.id), true);
  assert.equal(game.caseKind, "initial");
  assert.equal(game.completedCases, 0);
  assert.ok(first.pendingReward && second.pendingReward);
  tick(game, 20);
  assert.equal(game.elapsed, 0);
  collectReward(game, first);
  assert.equal(game.phase, "case");
  collectReward(game, second);
  assert.equal(game.phase, "playing");
  assert.equal(game.completedCases, 0);
  assert.equal(Object.values(first.inventory).reduce((a, b) => a + b, 0), 1);
  assert.equal(setReady(game, first.id, false), false);
});

test("boss telegraphs a damaging slam and a team wipe ends the run", () => {
  const game = createGame(() => 0.1);
  const player = addPlayer(game, "1", "Scout");
  game.completedCases = 4;
  game.elapsed = 899.99;
  tick(game, 0.02);
  collectReward(game, player);
  const boss = game.enemies.find(enemy => enemy.type === "boss");
  game.enemies = [boss];
  boss.x = player.x + 1; boss.y = player.y; boss.cooldown = 0;
  player.health = boss.damage;
  player.regenDelay = 6;
  tick(game, 0.1);
  assert.ok(boss.windup > 0);
  assert.equal(player.health, boss.damage);
  tick(game, 1.3);
  assert.equal(game.phase, "lost");
  assert.equal(player.alive, false);
});

test("damage interrupts regeneration until the player has been safe for six seconds", () => {
  const game = createGame();
  const player = addPlayer(game, "1", "Scout");
  game.enemies = [{ id: 1, x: player.x + 0.4, y: player.y, health: 100, speed: 1, damage: 10, cooldown: 0 }];
  tick(game, 0.1);
  assert.equal(player.health, 90);
  game.enemies = [];
  tick(game, 5);
  assert.equal(player.health, 90);
  tick(game, 2);
  assert.equal(player.health, 91.5);
});
