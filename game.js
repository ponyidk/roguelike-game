const SIZE = 21;
const BASE_STATS = { speed: 2.7, fireRate: 2.5, maxHealth: 100, damage: 25 };
const ITEMS = {
  boots: { name: "Quickstep Boots", description: "+18% movement speed", color: "#78d9bd", stat: "speed", multiplier: 1.18 },
  coil: { name: "Overclock Coil", description: "+20% attack speed", color: "#e9bd73", stat: "fireRate", multiplier: 1.2 },
  heart: { name: "Hollow Heart", description: "+25 max health", color: "#e38c81", stat: "maxHealth", amount: 25 },
  lens: { name: "Prism Lens", description: "+8 weapon damage", color: "#aa9ee6", stat: "damage", amount: 8 },
  tonic: { name: "Blood Tonic", description: "Restore 35 health", color: "#ef8b9b", heal: 35 }
};

function makeMap(random = Math.random) {
  const map = Array.from({ length: SIZE }, () => Array(SIZE).fill(1));
  const stack = [[1, 1]];
  map[1][1] = 0;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const choices = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dy]) =>
      x + dx > 0 && y + dy > 0 && x + dx < SIZE - 1 && y + dy < SIZE - 1 && map[y + dy][x + dx] === 1);
    if (!choices.length) { stack.pop(); continue; }
    const [dx, dy] = choices[Math.floor(random() * choices.length)];
    map[y + dy / 2][x + dx / 2] = 0;
    map[y + dy][x + dx] = 0;
    stack.push([x + dx, y + dy]);
  }
  // Open occasional loops so players and enemies have more than one route.
  for (let y = 2; y < SIZE - 2; y++) {
    for (let x = 2; x < SIZE - 2; x++) {
      if (map[y][x] && random() < 0.1 &&
        ((!map[y][x - 1] && !map[y][x + 1]) || (!map[y - 1][x] && !map[y + 1][x]))) map[y][x] = 0;
    }
  }
  return map;
}

function open(map, x, y, radius = 0.2) {
  return [[-radius, -radius], [radius, -radius], [-radius, radius], [radius, radius]]
    .every(([dx, dy]) => map[Math.floor(y + dy)]?.[Math.floor(x + dx)] === 0);
}

function move(map, entity, dx, dy) {
  if (open(map, entity.x + dx, entity.y)) entity.x += dx;
  if (open(map, entity.x, entity.y + dy)) entity.y += dy;
}

function visible(map, x1, y1, x2, y2) {
  const distance = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.ceil(distance / 0.08);
  for (let i = 1; i < steps; i++) {
    const x = x1 + (x2 - x1) * i / steps;
    const y = y1 + (y2 - y1) * i / steps;
    if (map[Math.floor(y)]?.[Math.floor(x)] !== 0) return false;
  }
  return true;
}

function createGame(random = Math.random) {
  const game = { map: makeMap(random), players: {}, enemies: [], items: [], wave: 0, nextId: 1, random, nextWave: 0 };
  startWave(game);
  return game;
}

function randomPosition(game, minDistance = 3) {
  const candidates = [];
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    if (!game.map[y][x] && Math.hypot(x - 1, y - 1) >= minDistance &&
      Object.values(game.players).every(p => Math.hypot(p.x - x - 0.5, p.y - y - 0.5) > 2)) candidates.push({ x: x + 0.5, y: y + 0.5 });
  }
  return candidates[Math.floor(game.random() * candidates.length)] || { x: 1.5, y: 1.5 };
}

function addItem(game, position, type) {
  const types = Object.keys(ITEMS);
  game.items.push({ id: game.nextId++, ...position, type: type || types[Math.floor(game.random() * types.length)] });
}

function startWave(game) {
  game.wave++;
  game.nextWave = 0;
  for (let i = 0; i < Math.min(4 + game.wave * 2, 24); i++) {
    game.enemies.push({ id: game.nextId++, ...randomPosition(game, 5), health: 45 + game.wave * 10, cooldown: 0, wander: game.random() * Math.PI * 2 });
  }
  for (let i = 0; i < 3; i++) addItem(game, randomPosition(game, 2));
}

function addPlayer(game, id, name) {
  const player = { id, name: String(name || "Wanderer").trim().slice(0, 18) || "Wanderer",
    x: 1.5, y: 1.5, angle: 0, health: 100, stats: { ...BASE_STATS }, inventory: {},
    kills: 0, alive: true, cooldown: 0, input: {} };
  game.players[id] = player;
  return player;
}

function applyItem(player, type) {
  const item = ITEMS[type];
  if (!item) return;
  if (item.heal) player.health = Math.min(player.stats.maxHealth, player.health + item.heal);
  else {
    if (item.multiplier) player.stats[item.stat] *= item.multiplier;
    else player.stats[item.stat] += item.amount;
    if (item.stat === "maxHealth") player.health += item.amount;
  }
  player.inventory[type] = (player.inventory[type] || 0) + 1;
}

function setInput(player, input) {
  if (!input || typeof input !== "object") return;
  const keys = ["forward", "back", "left", "right", "shoot"];
  player.input = Object.fromEntries(keys.map(key => [key, input[key] === true]));
  if (typeof input.angle === "number" && Number.isFinite(input.angle)) player.angle = Math.atan2(Math.sin(input.angle), Math.cos(input.angle));
}

function shoot(game, player) {
  let target = null;
  let nearest = 9;
  for (const enemy of game.enemies) {
    const dx = enemy.x - player.x, dy = enemy.y - player.y;
    const distance = Math.hypot(dx, dy);
    const diff = Math.atan2(Math.sin(Math.atan2(dy, dx) - player.angle), Math.cos(Math.atan2(dy, dx) - player.angle));
    if (distance < nearest && Math.abs(diff) < Math.atan2(0.35, distance) && visible(game.map, player.x, player.y, enemy.x, enemy.y)) {
      target = enemy; nearest = distance;
    }
  }
  if (target) {
    target.health -= player.stats.damage;
    if (target.health <= 0) {
      game.enemies = game.enemies.filter(enemy => enemy !== target);
      player.kills++;
      if (game.random() < 0.55) addItem(game, { x: target.x, y: target.y });
    }
  }
}

function tick(game, dt) {
  const players = Object.values(game.players).filter(p => p.alive);
  if (!players.length) return;
  for (const player of players) {
    player.cooldown = Math.max(0, player.cooldown - dt);
    const input = player.input;
    let forward = Number(!!input.forward) - Number(!!input.back);
    let strafe = Number(!!input.right) - Number(!!input.left);
    const magnitude = Math.hypot(forward, strafe);
    if (magnitude) {
      forward /= magnitude; strafe /= magnitude;
      move(game.map, player, (Math.cos(player.angle) * forward - Math.sin(player.angle) * strafe) * player.stats.speed * dt,
        (Math.sin(player.angle) * forward + Math.cos(player.angle) * strafe) * player.stats.speed * dt);
    }
    if (input.shoot && player.cooldown <= 0) { shoot(game, player); player.cooldown = 1 / player.stats.fireRate; }
    for (const item of [...game.items]) {
      if (Math.hypot(item.x - player.x, item.y - player.y) < 0.55) {
        applyItem(player, item.type);
        game.items = game.items.filter(i => i !== item);
      }
    }
  }
  for (const enemy of game.enemies) {
    enemy.cooldown = Math.max(0, enemy.cooldown - dt);
    const target = players.filter(p => p.alive).sort((a, b) => Math.hypot(a.x - enemy.x, a.y - enemy.y) - Math.hypot(b.x - enemy.x, b.y - enemy.y))[0];
    if (!target) break;
    const distance = Math.hypot(target.x - enemy.x, target.y - enemy.y);
    if (distance < 7 && visible(game.map, enemy.x, enemy.y, target.x, target.y)) {
      if (distance > 0.65) move(game.map, enemy, (target.x - enemy.x) / distance * dt * 1.05, (target.y - enemy.y) / distance * dt * 1.05);
      else if (enemy.cooldown <= 0) {
        target.health = Math.max(0, target.health - (10 + game.wave * 2));
        enemy.cooldown = 1;
        if (!target.health) target.alive = false;
      }
    } else {
      if (game.random() < dt * 0.7) enemy.wander += (game.random() - 0.5) * 2;
      const oldX = enemy.x, oldY = enemy.y;
      move(game.map, enemy, Math.cos(enemy.wander) * dt * 0.45, Math.sin(enemy.wander) * dt * 0.45);
      if (Math.hypot(enemy.x - oldX, enemy.y - oldY) < dt * 0.1) enemy.wander += 1.6;
    }
  }
  if (!game.enemies.length) {
    game.nextWave += dt;
    if (game.nextWave >= 5) startWave(game);
  }
}

function snapshot(game) {
  return { map: game.map, wave: game.wave, nextWave: game.nextWave, enemies: game.enemies,
    items: game.items, players: Object.values(game.players).map(({ input, cooldown, ...player }) => player) };
}

module.exports = { BASE_STATS, ITEMS, createGame, addPlayer, applyItem, setInput, tick, snapshot, open, visible };
