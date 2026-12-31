const canvas = document.querySelector("#world");
const ctx = canvas.getContext("2d");
const mapCanvas = document.querySelector("#minimap");
const mapCtx = mapCanvas.getContext("2d");
const $ = selector => document.querySelector(selector);
const itemInfo = {
  boots: { name: "Quickstep Boots", color: "#78d9bd", effect: "+18% MOVEMENT SPEED" },
  coil: { name: "Overclock Coil", color: "#e9bd73", effect: "+20% ATTACK SPEED" },
  heart: { name: "Hollow Heart", color: "#e38c81", effect: "+25 MAX HEALTH" },
  lens: { name: "Prism Lens", color: "#aa9ee6", effect: "+8 DAMAGE" },
  tonic: { name: "Blood Tonic", color: "#ef8b9b", effect: "RESTORE 35 HEALTH" }
};
const keys = {};
const spriteCache = {};
let state = null, id = null, joined = false, angle = 0, firing = false, lastShot = 0, lastInventory = {}, noticeUntil = 0;
let socket = null;

function connectionError(status, message) {
  $("#connection").textContent = status;
  $("#join").disabled = true;
  $("#connection-error").textContent = message;
  $("#connection-error").classList.remove("hidden");
}

function connect() {
  const configuredUrl = window.HOLLOW_SIGNAL_SERVER_URL;
  if (typeof configuredUrl !== "string") {
    connectionError("CONFIGURATION ERROR", "The multiplayer server URL is missing or invalid.");
    return;
  }
  if (!configuredUrl && location.hostname.endsWith(".github.io")) {
    connectionError("SERVER NOT CONFIGURED", "The multiplayer server has not been configured. Set the GAME_SERVER_URL repository variable and redeploy.");
    return;
  }
  const address = configuredUrl || `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`;
  let url;
  try { url = new URL(address); } catch {
    connectionError("CONFIGURATION ERROR", "The multiplayer server URL is invalid.");
    return;
  }
  if (!["ws:", "wss:"].includes(url.protocol) || (location.protocol === "https:" && url.protocol !== "wss:") || url.hash) {
    connectionError("CONFIGURATION ERROR", "Use a valid WebSocket URL (wss:// is required for HTTPS pages).");
    return;
  }
  try { socket = new WebSocket(url.href); } catch {
    connectionError("CONFIGURATION ERROR", "The multiplayer server URL cannot be used.");
    return;
  }
  socket.addEventListener("open", () => {
    $("#connection").textContent = "SIGNAL ONLINE";
    $("#connection-error").classList.add("hidden");
    $("#join").disabled = false;
  });
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.type === "welcome") { id = message.id; joined = true; angle = 0; lastInventory = {}; }
    if (message.type === "state") {
      state = message;
      const me = state.players.find(player => player.id === id);
      if (me && joined) updateHud(me);
    }
  });
  socket.addEventListener("close", () => {
    connectionError("SIGNAL OFFLINE", "Could not connect to the multiplayer server. Check that it is running and that its WebSocket URL is configured correctly.");
    if (joined) {
      document.exitPointerLock();
      $("#overlay-title").innerHTML = "SIGNAL<br>LOST.";
      $("#overlay-text").textContent = "The connection to the hollow was lost.";
      $("#overlay-button").innerHTML = "RECONNECT <span>↗</span>";
      $("#overlay").classList.remove("hidden");
    }
  });
}
connect();
$("#join-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: "join", name: $("#name").value }));
  $("#landing").classList.add("hidden");
  $("#landing-footer").classList.add("hidden");
  $("#hud").classList.remove("hidden");
  canvas.requestPointerLock();
});
$("#overlay-button").addEventListener("click", () => {
  if (!socket || socket.readyState !== WebSocket.OPEN) { location.reload(); return; }
  socket.send(JSON.stringify({ type: "restart" }));
  angle = 0; lastInventory = {}; firing = false;
  $("#overlay").classList.add("hidden");
  canvas.requestPointerLock();
});
document.addEventListener("keydown", event => {
  if (!joined) return;
  if (["KeyW", "KeyA", "KeyS", "KeyD", "Tab"].includes(event.code)) event.preventDefault();
  keys[event.code] = true;
  if (event.code === "Tab") $("#team").classList.remove("hidden");
});
document.addEventListener("keyup", event => {
  keys[event.code] = false;
  if (event.code === "Tab") $("#team").classList.add("hidden");
});
window.addEventListener("blur", () => { for (const key of Object.keys(keys)) keys[key] = false; firing = false; });
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== canvas) {
    firing = false;
    for (const key of Object.keys(keys)) keys[key] = false;
  }
});
document.addEventListener("mousemove", event => {
  if (document.pointerLockElement === canvas) angle += event.movementX * 0.0025;
});
document.addEventListener("mousedown", event => {
  if (!joined || event.button !== 0 || !$("#overlay").classList.contains("hidden")) return;
  if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
  else { firing = true; lastShot = performance.now(); }
});
document.addEventListener("mouseup", event => { if (event.button === 0) firing = false; });
setInterval(() => {
  if (!joined || !socket || socket.readyState !== WebSocket.OPEN) return;
  const active = document.pointerLockElement === canvas;
  socket.send(JSON.stringify({ type: "input", angle, forward: active && !!keys.KeyW, back: active && !!keys.KeyS,
    left: active && !!keys.KeyA, right: active && !!keys.KeyD, shoot: active && firing }));
}, 1000 / 30);

function updateHud(me) {
  $("#wave").textContent = `WAVE ${String(state.wave).padStart(2, "0")}`;
  $("#remaining").textContent = String(state.enemies.length).padStart(2, "0");
  $("#health").textContent = Math.ceil(me.health);
  $("#max-health").textContent = `/ ${me.stats.maxHealth}`;
  $("#health-bar").style.width = `${100 * me.health / me.stats.maxHealth}%`;
  $("#stats").textContent = `SPD ${me.stats.speed.toFixed(1)}  /  RATE ${me.stats.fireRate.toFixed(1)}  /  DMG ${me.stats.damage}`;
  $("#inventory").textContent = Object.entries(me.inventory).map(([type, count]) => `${itemInfo[type].name} ×${count}`).join("  ·  ") || "NO RELICS COLLECTED";
  for (const [type, count] of Object.entries(me.inventory)) {
    if (count > (lastInventory[type] || 0)) {
      $("#notice").textContent = `RELIC ACQUIRED  /  ${itemInfo[type].name.toUpperCase()}  /  ${itemInfo[type].effect}`;
      noticeUntil = performance.now() + 2500;
    }
  }
  lastInventory = { ...me.inventory };
  if (state.nextWave > 0) {
    $("#notice").textContent = `THE HOLLOW STIRS  /  NEXT WAVE IN ${Math.ceil(5 - state.nextWave)}`;
    noticeUntil = performance.now() + 500;
  }
  $("#team").replaceChildren();
  const title = document.createElement("div");
  title.className = "micro"; title.textContent = "WANDERERS IN THE HOLLOW";
  $("#team").append(title);
  for (const player of state.players) {
    const row = document.createElement("div");
    row.textContent = `${player.name}${player.id === id ? " (YOU)" : ""}  —  ${player.alive ? `${Math.ceil(player.health)} HP` : "FALLEN"}  /  ${player.kills} KILLS`;
    $("#team").append(row);
  }
  if (!me.alive && $("#overlay").classList.contains("hidden")) {
    document.exitPointerLock();
    $("#overlay").classList.remove("hidden");
  }
}

function castRay(map, x, y, rayX, rayY) {
  let mapX = Math.floor(x), mapY = Math.floor(y);
  const deltaX = Math.abs(1 / rayX), deltaY = Math.abs(1 / rayY);
  const stepX = rayX < 0 ? -1 : 1, stepY = rayY < 0 ? -1 : 1;
  let sideX = (rayX < 0 ? x - mapX : mapX + 1 - x) * deltaX;
  let sideY = (rayY < 0 ? y - mapY : mapY + 1 - y) * deltaY;
  let side = 0, distance = 20;
  for (let i = 0; i < 50; i++) {
    if (sideX < sideY) { distance = sideX; sideX += deltaX; mapX += stepX; side = 0; }
    else { distance = sideY; sideY += deltaY; mapY += stepY; side = 1; }
    if (map[mapY]?.[mapX] !== 0) break;
  }
  const hit = side ? x + distance * rayX : y + distance * rayY;
  return { distance: Math.max(distance, 0.01), side, texture: hit - Math.floor(hit), cell: mapX + mapY };
}

function drawScene(view, time) {
  const w = canvas.width, h = canvas.height, horizon = h * 0.5;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#111b17"); sky.addColorStop(1, "#39463a");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, horizon);
  const floor = ctx.createLinearGradient(0, horizon, 0, h);
  floor.addColorStop(0, "#364337"); floor.addColorStop(1, "#101711");
  ctx.fillStyle = floor; ctx.fillRect(0, horizon, w, h - horizon);
  const depth = [];
  const dirX = Math.cos(view.angle), dirY = Math.sin(view.angle);
  const planeX = -dirY * 0.68, planeY = dirX * 0.68;
  for (let x = 0; x < w; x += 2) {
    const cameraX = 2 * x / w - 1;
    const ray = castRay(state.map, view.x, view.y, dirX + planeX * cameraX, dirY + planeY * cameraX);
    depth[x / 2] = ray.distance;
    const height = Math.min(h * 4, h / ray.distance);
    const shade = Math.max(12, 72 - ray.distance * 10 - ray.side * 8 + (ray.cell % 3) * 2);
    const seam = ray.texture < 0.025 || ray.texture > 0.975;
    const value = seam ? shade * 0.65 : shade;
    ctx.fillStyle = `rgb(${value * 0.75},${value},${value * 0.78})`;
    ctx.fillRect(x, horizon - height / 2, 2, height);
    if (ray.distance < 7 && !seam) {
      ctx.fillStyle = `rgba(6,13,9,${Math.max(0, 0.3 - ray.distance * 0.03)})`;
      for (let band = -1; band <= 1; band++) ctx.fillRect(x, horizon + height * band / 4, 2, Math.max(1, height / 100));
    }
  }
  if (joined) {
    const sprites = [
      ...state.enemies.map(entity => ({ ...entity, kind: "enemy" })),
      ...state.items.map(entity => ({ ...entity, kind: "item" })),
      ...state.players.filter(player => player.id !== id && player.alive).map(entity => ({ ...entity, kind: "player" }))
    ].map(entity => ({ ...entity, dist: Math.hypot(entity.x - view.x, entity.y - view.y) })).sort((a, b) => b.dist - a.dist);
    for (const sprite of sprites) drawSprite(sprite, view, dirX, dirY, planeX, planeY, depth, time);
    drawWeapon(w, h, time);
  }
  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.12, w / 2, h / 2, w * 0.7);
  vignette.addColorStop(0, "rgba(0,0,0,0)"); vignette.addColorStop(1, joined ? "rgba(2,7,3,.65)" : "rgba(2,7,3,.85)");
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
  if (!joined) { ctx.fillStyle = "rgba(7,14,9,.48)"; ctx.fillRect(0, 0, w, h); }
}

function drawSprite(sprite, view, dirX, dirY, planeX, planeY, depth, time) {
  const dx = sprite.x - view.x, dy = sprite.y - view.y;
  const inv = 1 / (planeX * dirY - dirX * planeY);
  const transformX = inv * (dirY * dx - dirX * dy);
  const transformY = inv * (-planeY * dx + planeX * dy);
  if (transformY <= 0.1) return;
  const w = canvas.width, h = canvas.height;
  const size = Math.min(h * 3, h / transformY);
  const screenX = w / 2 * (1 + transformX / transformY);
  const spriteCanvas = getSprite(sprite);
  const spriteHeight = sprite.kind === "item" ? size * 0.55 : size * 0.9;
  const spriteWidth = spriteHeight * 100 / 140;
  const left = screenX - spriteWidth / 2;
  const top = h / 2 + size * 0.4 - spriteHeight + (sprite.kind === "item" ? Math.sin(time / 450) * 3 : 0);
  for (let x = Math.max(0, Math.floor(left / 2) * 2); x < Math.min(w, left + spriteWidth); x += 2) {
    if (transformY < depth[Math.floor(x / 2)]) {
      const sourceX = (x - left) / spriteWidth * 100;
      if (sourceX >= 0 && sourceX < 100) ctx.drawImage(spriteCanvas, sourceX, 0, Math.min(100 - sourceX, 200 / spriteWidth), 140, x, top, 2, spriteHeight);
    }
  }
}

function getSprite(sprite) {
  const key = sprite.kind === "item" ? sprite.type : sprite.kind;
  if (spriteCache[key]) return spriteCache[key];
  const spriteCanvas = document.createElement("canvas");
  spriteCanvas.width = 100; spriteCanvas.height = 140;
  const s = spriteCanvas.getContext("2d");
  if (sprite.kind === "enemy") {
    s.fillStyle = "#101b15"; s.beginPath(); s.ellipse(50, 77, 35, 54, 0, 0, Math.PI * 2); s.fill();
    s.fillStyle = "#283b2c"; s.beginPath(); s.ellipse(50, 60, 28, 38, 0, 0, Math.PI * 2); s.fill();
    s.fillStyle = "#c9e78f"; s.shadowColor = "#c9e78f"; s.shadowBlur = 12;
    s.fillRect(33, 54, 9, 4); s.fillRect(58, 54, 9, 4);
  } else if (sprite.kind === "item") {
    s.shadowColor = itemInfo[sprite.type].color; s.shadowBlur = 22;
    s.fillStyle = itemInfo[sprite.type].color; s.beginPath();
    s.moveTo(50, 32); s.lineTo(72, 66); s.lineTo(50, 100); s.lineTo(28, 66); s.closePath(); s.fill();
    s.shadowBlur = 0; s.strokeStyle = "#efffe6"; s.lineWidth = 2; s.stroke();
  } else {
    s.fillStyle = "#a6bf9a"; s.beginPath(); s.arc(50, 35, 17, 0, Math.PI * 2); s.fill();
    s.fillStyle = "#718a70"; s.fillRect(27, 55, 46, 60);
    s.fillStyle = "#415443"; s.fillRect(27, 110, 18, 30); s.fillRect(55, 110, 18, 30);
  }
  spriteCache[key] = spriteCanvas;
  return spriteCanvas;
}

function drawWeapon(w, h, time) {
  const bob = (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD) && document.pointerLockElement === canvas ? Math.sin(time / 150) * 3 : 0;
  const flash = firing && (time - lastShot) % 400 < 65;
  ctx.save(); ctx.translate(w / 2, h + bob);
  if (flash) {
    ctx.fillStyle = "rgba(222,239,177,.8)"; ctx.beginPath(); ctx.moveTo(0, -h * .33); ctx.lineTo(-18, -h * .23); ctx.lineTo(0, -h * .26); ctx.lineTo(16, -h * .22); ctx.fill();
  }
  ctx.fillStyle = "#131d16"; ctx.beginPath(); ctx.moveTo(-50, 0); ctx.lineTo(-32, -h * .17); ctx.lineTo(-18, -h * .2); ctx.lineTo(-13, -h * .29); ctx.lineTo(13, -h * .29); ctx.lineTo(18, -h * .2); ctx.lineTo(32, -h * .17); ctx.lineTo(50, 0); ctx.fill();
  ctx.fillStyle = "#465748"; ctx.fillRect(-10, -h * .28, 20, h * .13);
  ctx.fillStyle = "#9fb58d"; ctx.fillRect(-2, -h * .26, 4, h * .065);
  ctx.restore();
}

function drawMap(me) {
  const scale = mapCanvas.width / state.map.length;
  mapCtx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  for (let y = 0; y < state.map.length; y++) for (let x = 0; x < state.map[y].length; x++) {
    if (Math.hypot(x + 0.5 - me.x, y + 0.5 - me.y) > 5) continue;
    mapCtx.fillStyle = state.map[y][x] ? "#586b57" : "#1d2b20";
    mapCtx.fillRect(x * scale, y * scale, scale - 0.5, scale - 0.5);
  }
  for (const player of state.players.filter(p => p.alive)) {
    mapCtx.fillStyle = player.id === id ? "#d8efa6" : "#8ccfc0";
    mapCtx.beginPath(); mapCtx.arc(player.x * scale, player.y * scale, 2.5, 0, Math.PI * 2); mapCtx.fill();
  }
  mapCtx.strokeStyle = "#d8efa6"; mapCtx.beginPath(); mapCtx.moveTo(me.x * scale, me.y * scale);
  mapCtx.lineTo((me.x + Math.cos(angle) * 0.8) * scale, (me.y + Math.sin(angle) * 0.8) * scale); mapCtx.stroke();
}

function render(time) {
  const width = Math.min(800, Math.max(320, Math.floor(window.innerWidth / 2) * 2));
  const height = Math.round(width * window.innerHeight / window.innerWidth);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  if (state) {
    const me = state.players.find(player => player.id === id);
    const view = me && joined ? { ...me, angle } : { x: 1.5, y: 1.5, angle: Math.sin(time / 8000) * 0.35 };
    drawScene(view, time);
    if (me && joined) drawMap(me);
  }
  if (time > noticeUntil) $("#notice").textContent = "";
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
