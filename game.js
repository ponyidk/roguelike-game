const { terrainHeight } = require("./public/terrain");
const { ITEMS } = require("./public/items");

const SIZE = 49;
const SPAWN = Math.floor(SIZE / 2) + 0.5;
const MAX_ENEMIES = 80;
const CASE_INTERVAL = 180;
const RUN_DURATION = 900;
const BASE_STATS = { speed: 2.7, fireRate: 2.5, maxHealth: 100, damage: 25 };
const MAX_PITCH = 1.45;
const JUMP_SPEED = 3.2;
const GRAVITY = 14;
const DEATH_DURATION = 0.8;
const REVIVE_DURATION = 3;
const REVIVE_RADIUS = 1.6;
const SHRINE_DURATION = 12;
const SHRINE_RADIUS = 3;
const ENEMY_TYPES = {
  sprout: { size: 1, health: 38, speed: 1.4, damage: 7 },
  cloud: { size: 1.4, health: 65, speed: 1.05, damage: 12 },
  brute: { size: 2, health: 130, speed: 0.78, damage: 20 }
};

function makeTerrain(random) {
  const phases = [random(), random(), random()].map(value => value * Math.PI * 2);
  const sample = (x, y) => 1.1 + 0.6 * Math.sin(x * 0.27 + phases[0]) +
    0.55 * Math.cos(y * 0.22 + phases[1]) + 0.35 * Math.sin((x + y) * 0.24 + phases[2]);
  return Array.from({ length: SIZE + 1 }, (_, y) => Array.from({ length: SIZE + 1 }, (_, x) => {
    const x0 = Math.floor((x - 1) / 2) * 2 + 1, y0 = Math.floor((y - 1) / 2) * 2 + 1;
    const dx = (x - x0) / 2, dy = (y - y0) / 2;
    const a = sample(x0, y0), b = sample(x0 + 2, y0), c = sample(x0 + 2, y0 + 2), d = sample(x0, y0 + 2);
    const height = dx >= dy ? a + dx * (b - a) + dy * (c - b) : a + dy * (d - a) + dx * (c - d);
    return Math.round(height * 1000) / 1000;
  }));
}

function open(map, x, y, radius = 0.2) {
  return [[-radius, -radius], [radius, -radius], [-radius, radius], [radius, radius]]
    .every(([dx, dy]) => map[Math.floor(y + dy)]?.[Math.floor(x + dx)] === 0);
}

function move(map, entity, dx, dy) {
  if (open(map, entity.x + dx, entity.y)) entity.x += dx;
  if (open(map, entity.x, entity.y + dy)) entity.y += dy;
}

function clearShot(game, x1, y1, z1, x2, y2, z2) {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 0.1);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
    if (game.map[Math.floor(y)]?.[Math.floor(x)] !== 0 ||
      z1 + (z2 - z1) * t <= terrainHeight(game.terrain, x, y)) return false;
  }
  return true;
}

function createGame(random = Math.random) {
  const map = Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => Number(x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1)));
  const game = { map, terrain: makeTerrain(random), players: {}, enemies: [], threat: 1, elapsed: 0,
    phase: "lobby", hostId: null, caseKind: null, completedCases: 0, enemyTimer: 0, nextId: 1, random,
    shrines: [
      { id: 1, x: 24.5, y: 12.5, reward: "boots", charge: 0, active: false, complete: false },
      { id: 2, x: 12.5, y: 34.5, reward: "coil", charge: 0, active: false, complete: false },
      { id: 3, x: 36.5, y: 34.5, reward: "lens", charge: 0, active: false, complete: false }
    ] };
  for (let i = 0; i < 6; i++) spawnEnemy(game);
  for (const [x, y, reward] of [[11.5, 11.5, "heart"], [37.5, 11.5, "lens"], [24.5, 38.5, "coil"]]) {
    game.enemies.push({ id: game.nextId++, x, y, type: "miniboss", size: 2.5, health: 300, maxHealth: 300,
      speed: 0.9, damage: 16, cooldown: 0, windup: 0, moving: false, hitSeq: 0, reward });
  }
  return game;
}

function randomPosition(game, minDistance = 3) {
  const players = Object.values(game.players).filter(player => player.alive);
  const anchor = players.length ? players[Math.floor(game.random() * players.length)] : { x: SPAWN, y: SPAWN };
  const candidates = [];
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    const distance = Math.hypot(x + 0.5 - anchor.x, y + 0.5 - anchor.y);
    if (!game.map[y][x] && distance >= minDistance && distance <= 12 &&
      players.every(p => Math.hypot(p.x - x - 0.5, p.y - y - 0.5) > Math.max(2, minDistance))) candidates.push({ x: x + 0.5, y: y + 0.5 });
  }
  return candidates.length ? candidates[Math.floor(game.random() * candidates.length)] : null;
}

function spawnEnemy(game) {
  if (game.enemies.length >= MAX_ENEMIES) return;
  const position = randomPosition(game, 6);
  if (!position) return;
  const roll = game.random();
  const type = roll < 0.35 ? "sprout" : roll < Math.max(0.5, 0.85 - game.threat * 0.01) ? "cloud" : "brute";
  const base = ENEMY_TYPES[type];
  const health = Math.round(base.health * (1 + Math.min(game.threat - 1, 30) * 0.035));
  game.enemies.push({ id: game.nextId++, ...position, type, size: base.size, health, maxHealth: health,
    speed: base.speed + Math.min((game.threat - 1) * 0.015, 0.4),
    damage: Math.round(base.damage * (1 + Math.min(game.threat - 1, 30) * 0.025)), cooldown: 0, moving: false, hitSeq: 0 });
}

function addPlayer(game, id, name) {
  const player = { id, name: String(name || "Pony").trim().slice(0, 18) || "Pony",
    x: SPAWN, y: SPAWN, z: 0, verticalSpeed: 0, angle: 0, pitch: 0, health: 100, stats: { ...BASE_STATS }, inventory: {},
    kills: 0, hits: 0, shots: 0, alive: true, ready: false, cooldown: 0, regenDelay: 0, input: {}, pendingReward: null,
    reviveTarget: null, reviveProgress: 0, reviveSeq: 0 };
  game.players[id] = player;
  if (!game.hostId) game.hostId = id;
  return player;
}

function setReady(game, id, ready) {
  if (game.phase !== "lobby" || !game.players[id] || typeof ready !== "boolean") return false;
  game.players[id].ready = ready;
  return true;
}

function startRun(game, id) {
  const players = Object.values(game.players);
  if (game.phase !== "lobby" || game.hostId !== id || !players.length || players.some(player => !player.ready)) return false;
  beginCase(game, "initial");
  return true;
}

function rollItem(game) {
  const types = Object.keys(ITEMS);
  return types[Math.floor(game.random() * types.length)];
}

function beginCase(game, kind) {
  game.phase = "case";
  game.caseKind = kind;
  for (const player of Object.values(game.players)) {
    player.input = {};
    player.reviveTarget = null; player.reviveProgress = 0;
    if (player.alive) player.pendingReward = rollItem(game);
  }
  for (const shrine of game.shrines) shrine.active = false;
}

function spawnBoss(game) {
  const position = randomPosition(game, 8) || { x: SPAWN, y: SPAWN };
  const health = 1500 + Object.values(game.players).filter(player => player.alive).length * 400;
  game.enemies.push({ id: game.nextId++, ...position, type: "boss", size: 4.5, health, maxHealth: health,
    speed: 0.85, damage: 28, cooldown: 3, windup: 0, moving: false, hitSeq: 0 });
  game.phase = "boss";
}

function checkRun(game) {
  const players = Object.values(game.players);
  if (!players.length || ["lobby", "victory", "won", "lost"].includes(game.phase)) return;
  if (!players.some(player => player.alive)) { game.phase = "lost"; return; }
  if (game.phase === "case" && players.every(player => !player.alive || !player.pendingReward)) {
    if (game.caseKind === "initial") game.phase = "playing";
    else {
      game.completedCases++;
      if (game.completedCases * CASE_INTERVAL >= RUN_DURATION) spawnBoss(game);
      else game.phase = "playing";
    }
    game.caseKind = null;
  }
}

function collectReward(game, player) {
  if (game.phase !== "case" || !player.alive || !player.pendingReward) return;
  applyItem(player, player.pendingReward);
  player.pendingReward = null;
  checkRun(game);
}

function damagePlayer(player, damage) {
  player.health = Math.max(0, player.health - damage);
  player.regenDelay = 6;
  if (!player.health) {
    player.alive = false;
    player.z = 0; player.verticalSpeed = 0; player.input = {};
    player.reviveTarget = null; player.reviveProgress = 0;
  }
}

function removePlayer(game, id) {
  delete game.players[id];
  if (game.hostId === id) game.hostId = Object.keys(game.players)[0] || null;
  checkRun(game);
}

function applyItem(player, type) {
  const item = ITEMS[type];
  if (!item) return;
  if (item.heal) {
    if (player.alive) player.health = Math.min(player.stats.maxHealth, player.health + item.heal);
  }
  else {
    if (item.multiplier) player.stats[item.stat] *= item.multiplier;
    else player.stats[item.stat] += item.amount;
    if (item.stat === "maxHealth" && player.alive) player.health += item.amount;
  }
  player.inventory[type] = (player.inventory[type] || 0) + 1;
}

function setInput(player, input) {
  if (!input || typeof input !== "object") return;
  const keys = ["forward", "back", "left", "right", "shoot", "jump", "interact"];
  if (input.jump === true && !player.input.jump && player.z === 0 && player.verticalSpeed === 0) player.verticalSpeed = JUMP_SPEED;
  player.input = Object.fromEntries(keys.map(key => [key, input[key] === true]));
  if (typeof input.angle === "number" && Number.isFinite(input.angle)) player.angle = Math.atan2(Math.sin(input.angle), Math.cos(input.angle));
  if (typeof input.pitch === "number" && Number.isFinite(input.pitch)) player.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, input.pitch));
}

function shoot(game, player) {
  let target = null;
  let nearest = 18;
  const eyeHeight = terrainHeight(game.terrain, player.x, player.y) + player.z + 0.8;
  for (const enemy of game.enemies) {
    if (enemy.dead) continue;
    const dx = enemy.x - player.x, dy = enemy.y - player.y;
    const distance = Math.hypot(dx, dy);
    const diff = Math.atan2(Math.sin(Math.atan2(dy, dx) - player.angle), Math.cos(Math.atan2(dy, dx) - player.angle));
    const shotHeight = eyeHeight + Math.tan(player.pitch) * distance * Math.cos(diff);
    const enemyHeight = terrainHeight(game.terrain, enemy.x, enemy.y);
    const size = enemy.size || 1.4;
    if (distance < nearest && Math.abs(diff) < Math.atan2(size * 0.25, distance) && shotHeight >= enemyHeight + 0.1 &&
      shotHeight <= enemyHeight + size && clearShot(game, player.x, player.y, eyeHeight, enemy.x, enemy.y, shotHeight)) {
      target = enemy; nearest = distance;
    }
  }
  if (target) {
    player.hits++;
    target.hitSeq = (target.hitSeq || 0) + 1;
    target.health -= player.stats.damage;
    if (target.health <= 0) {
      target.health = 0;
      target.dead = true;
      target.moving = false;
      target.deathRemaining = DEATH_DURATION;
      player.kills++;
      if (target.type === "miniboss") for (const teammate of Object.values(game.players)) applyItem(teammate, target.reward);
      if (target.type === "boss") game.phase = "victory";
    }
  }
}

function tick(game, dt) {
  if (game.phase === "victory") {
    const boss = game.enemies.find(enemy => enemy.type === "boss" && enemy.dead);
    if (!boss || (boss.deathRemaining -= dt) <= 0) {
      game.enemies = game.enemies.filter(enemy => enemy !== boss);
      game.phase = "won";
    }
    return;
  }
  if (["lobby", "case", "won", "lost"].includes(game.phase)) return;
  const players = Object.values(game.players).filter(p => p.alive);
  if (!players.length) return;
  if (game.phase === "playing") {
    const nextCase = (game.completedCases + 1) * CASE_INTERVAL;
    if (game.elapsed + dt >= nextCase) {
      game.elapsed = nextCase;
      beginCase(game, "timed");
      return;
    }
    game.elapsed += dt;
  }
  game.threat = 1 + Math.floor(game.elapsed / 30);
  for (const player of players) {
    player.cooldown = Math.max(0, player.cooldown - dt);
    const regenTime = Math.max(0, dt - player.regenDelay);
    player.regenDelay = Math.max(0, player.regenDelay - dt);
    if (regenTime) player.health = Math.min(player.stats.maxHealth, player.health + regenTime * 1.5);
    if (player.z > 0 || player.verticalSpeed > 0) {
      player.z += player.verticalSpeed * dt - GRAVITY * dt * dt / 2;
      player.verticalSpeed -= GRAVITY * dt;
      if (player.z <= 0) { player.z = 0; player.verticalSpeed = 0; }
    }
    const input = player.input;
    let forward = Number(!!input.forward) - Number(!!input.back);
    let strafe = Number(!!input.right) - Number(!!input.left);
    const magnitude = Math.hypot(forward, strafe);
    if (magnitude) {
      forward /= magnitude; strafe /= magnitude;
      move(game.map, player, (Math.cos(player.angle) * forward - Math.sin(player.angle) * strafe) * player.stats.speed * dt,
        (Math.sin(player.angle) * forward + Math.cos(player.angle) * strafe) * player.stats.speed * dt);
    }
    if (input.shoot && player.cooldown <= 0) { player.shots++; shoot(game, player); player.cooldown = 1 / player.stats.fireRate; }
    const target = input.interact && Object.values(game.players)
      .filter(other => !other.alive && Math.hypot(other.x - player.x, other.y - player.y) <= REVIVE_RADIUS)
      .sort((a, b) => Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y))[0];
    if (!target) { player.reviveTarget = null; player.reviveProgress = 0; }
    else {
      if (player.reviveTarget !== target.id) { player.reviveTarget = target.id; player.reviveProgress = 0; }
      player.reviveProgress = Math.min(REVIVE_DURATION, player.reviveProgress + dt);
      if (player.reviveProgress >= REVIVE_DURATION) {
        target.alive = true; target.health = Math.max(1, target.stats.maxHealth * 0.5);
        target.regenDelay = 6; target.input = {}; target.reviveSeq++;
        player.reviveTarget = null; player.reviveProgress = 0;
      }
    }
    if (game.phase === "victory") return;
  }
  for (const shrine of game.shrines) {
    if (shrine.complete) continue;
    shrine.active = players.some(player => player.alive && Math.hypot(player.x - shrine.x, player.y - shrine.y) <= SHRINE_RADIUS);
    if (!shrine.active) continue;
    shrine.charge = Math.min(SHRINE_DURATION, shrine.charge + dt);
    if (shrine.charge >= SHRINE_DURATION) {
      shrine.complete = true; shrine.active = false;
      for (const player of Object.values(game.players)) applyItem(player, shrine.reward);
    }
  }
  for (const enemy of game.enemies) {
    if (enemy.dead) { enemy.deathRemaining -= dt; continue; }
    enemy.moving = false;
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    const target = players.filter(p => p.alive).sort((a, b) => Math.hypot(a.x - enemy.x, a.y - enemy.y) - Math.hypot(b.x - enemy.x, b.y - enemy.y))[0];
    if (!target) break;
    const distance = Math.hypot(target.x - enemy.x, target.y - enemy.y);
    if (enemy.type === "miniboss" && !enemy.awake) {
      if (distance > 8) continue;
      enemy.awake = true;
    }
    const slams = enemy.type === "boss" || enemy.type === "miniboss";
    if (slams && enemy.windup > 0) {
      enemy.windup -= dt;
      if (enemy.windup <= 0) {
        enemy.windup = 0;
        enemy.cooldown = enemy.type === "boss" ? 3 : 2.3;
        const radius = enemy.type === "boss" ? 3.2 : 1.8;
        for (const player of players.filter(p => p.alive && Math.hypot(p.x - enemy.x, p.y - enemy.y) < radius)) {
          damagePlayer(player, enemy.damage);
        }
      }
    } else if (distance > (enemy.type === "boss" ? 2 : enemy.type === "miniboss" ? 1.1 : 0.65)) {
      const speed = enemy.speed || 1.05;
      const oldX = enemy.x, oldY = enemy.y;
      move(game.map, enemy, (target.x - enemy.x) / distance * dt * speed, (target.y - enemy.y) / distance * dt * speed);
      enemy.moving = enemy.x !== oldX || enemy.y !== oldY;
    } else if (enemy.cooldown <= 0) {
      if (slams) enemy.windup = enemy.type === "boss" ? 1.2 : 0.9;
      else {
        damagePlayer(target, enemy.damage || 12);
        enemy.cooldown = 1;
      }
    }
  }
  game.enemies = game.enemies.filter(enemy => !enemy.dead || enemy.deathRemaining > 0);
  checkRun(game);
  if (game.phase === "lost") return;
  game.enemyTimer += dt;
  const spawnInterval = Math.max(2, 4.5 - (game.threat - 1) * 0.08);
  while (game.enemyTimer >= spawnInterval) {
    game.enemyTimer -= spawnInterval;
    for (let i = 0; i < 1 + Math.floor((players.length - 1) / 2); i++) spawnEnemy(game);
  }
}

function snapshot(game) {
  return { threat: game.threat, elapsed: game.elapsed, phase: game.phase, hostId: game.hostId, caseKind: game.caseKind, completedCases: game.completedCases,
    enemies: game.enemies, shrines: game.shrines,
    interactionRules: { reviveDuration: REVIVE_DURATION, reviveRadius: REVIVE_RADIUS, shrineDuration: SHRINE_DURATION, shrineRadius: SHRINE_RADIUS },
    players: Object.values(game.players).map(({ input, cooldown, verticalSpeed, regenDelay, ...player }) => player) };
}

module.exports = { BASE_STATS, ITEMS, createGame, addPlayer, removePlayer, setReady, startRun, applyItem, collectReward, setInput, tick, snapshot, open };
