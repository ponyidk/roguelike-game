const canvas = document.querySelector("#world");
const ctx = canvas.getContext("2d");
const mapCanvas = document.querySelector("#minimap");
const mapCtx = mapCanvas.getContext("2d");
const $ = selector => document.querySelector(selector);
function showIntro() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const intro = $("#intro"), skip = $("#intro-skip");
  const background = [$(".topbar"), $("main"), $("#landing-footer")];
  for (const element of background) element.inert = true;
  intro.classList.remove("hidden");
  skip.focus({ preventScroll: true });
  let timer;
  function finishIntro() {
    clearTimeout(timer);
    const restoreFocus = document.activeElement === skip;
    intro.classList.add("hidden");
    for (const element of background) element.inert = false;
    if (restoreFocus) $("#name").focus({ preventScroll: true });
  }
  skip.addEventListener("click", finishIntro, { once: true });
  timer = setTimeout(finishIntro, 3900);
}
showIntro();
const itemInfo = ITEMS;
const keys = {};
const spriteCache = {};
let state = null, id = null, joined = false, solo = false, angle = 0, pitch = 0, firing = false, lastShot = -Infinity, lastInventory = {}, noticeUntil = 0;
let world = null, terrainFaces = [], lastThreat = 0;
let lastHealth = null, lastHits = 0, lastKills = 0, lastShots = 0, lastPhase = null, lastBossWindup = 0, activeCase = 0, caseTimer = null;
const enemyHits = new Map();
let audioContext = null, musicStarting = false;
let socket = null;

const defaults = { volume: 60, musicVolume: 35, graphics: "medium", movement: "wasd", sensitivity: 5, fov: 100 };
let settings = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem("pony-panic-settings") || "{}");
  if (Number.isFinite(saved.volume)) settings.volume = Math.max(0, Math.min(100, saved.volume));
  if (Number.isFinite(saved.musicVolume)) settings.musicVolume = Math.max(0, Math.min(100, saved.musicVolume));
  if (["low", "medium", "high"].includes(saved.graphics)) settings.graphics = saved.graphics;
  if (["wasd", "arrows"].includes(saved.movement)) settings.movement = saved.movement;
  if (Number.isFinite(saved.sensitivity)) settings.sensitivity = Math.max(1, Math.min(10, saved.sensitivity));
  if (Number.isFinite(saved.fov)) settings.fov = Math.max(70, Math.min(120, saved.fov));
} catch (error) {
  console.warn("Could not load settings:", error);
  $("#settings-status").textContent = "Saved settings could not be loaded.";
}
const music = new Audio();
music.preload = "none";
music.src = "music.mp3";
music.loop = true;
music.volume = settings.musicVolume / 100;
const musicError = "Music could not be played. Check the audio file or reload the page.";
music.addEventListener("error", () => {
  console.warn("Music playback failed:", music.error);
  $("#settings-status").textContent = musicError;
});

function refreshSettings() {
  $("#volume").value = settings.volume;
  $("#volume-value").textContent = `${settings.volume}%`;
  $("#music-volume").value = settings.musicVolume;
  $("#music-volume-value").textContent = `${settings.musicVolume}%`;
  $("#graphics").value = settings.graphics;
  $("#fov").value = settings.fov;
  $("#fov-value").textContent = `${settings.fov}°`;
  $("#movement").value = settings.movement;
  $("#sensitivity").value = settings.sensitivity;
  $("#sensitivity-value").textContent = String(settings.sensitivity);
  const movement = settings.movement === "wasd" ? "W A S D" : "ARROWS";
  $("#controls").innerHTML = `${movement} <span>MOVE</span> &nbsp; SPACE <span>JUMP</span> &nbsp; MOUSE <span>LOOK & FIRE</span> &nbsp; TAB <span>STATS</span> &nbsp; ESC <span>RELEASE CURSOR</span>`;
}
function saveSettings() {
  settings.volume = Number($("#volume").value);
  settings.musicVolume = Number($("#music-volume").value);
  settings.graphics = $("#graphics").value;
  settings.fov = Number($("#fov").value);
  settings.movement = $("#movement").value;
  settings.sensitivity = Number($("#sensitivity").value);
  try { localStorage.setItem("pony-panic-settings", JSON.stringify(settings)); $("#settings-status").textContent = ""; }
  catch (error) { console.warn("Could not save settings:", error); $("#settings-status").textContent = "Settings could not be saved in this browser."; }
  music.volume = settings.musicVolume / 100;
  if (music.paused && settings.musicVolume > 0) startMusic();
  refreshSettings();
}
for (const selector of ["#volume", "#music-volume", "#graphics", "#fov", "#movement", "#sensitivity"]) $(selector).addEventListener("input", saveSettings);
refreshSettings();

function startMusic() {
  if (!music.paused || musicStarting || settings.musicVolume === 0) return;
  musicStarting = true;
  music.play().then(() => {
    musicStarting = false;
    if ($("#settings-status").textContent === musicError) $("#settings-status").textContent = "";
  }).catch(error => {
    musicStarting = false;
    console.warn("Could not play music:", error);
    $("#settings-status").textContent = musicError;
  });
}

function startAudio() {
  startMusic();
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) { $("#settings-status").textContent = "Sound is unavailable in this browser."; return; }
  if (!audioContext) audioContext = new Audio();
  if (audioContext.state === "suspended") audioContext.resume().catch(error => {
    console.warn("Could not start sound:", error);
    $("#settings-status").textContent = "Sound could not be started. Interact with the game to try again.";
  });
}
function sound(frequency, duration = 0.1) {
  if (!audioContext || audioContext.state !== "running" || settings.volume === 0) return;
  const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
  oscillator.type = "sine"; oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(settings.volume / 100 * 0.08, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
  oscillator.connect(gain); gain.connect(audioContext.destination);
  oscillator.start(); oscillator.stop(audioContext.currentTime + duration);
}
document.addEventListener("pointerdown", startAudio, { once: true });
document.addEventListener("keydown", startAudio, { once: true });
function releasePointer() {
  if (document.pointerLockElement) document.exitPointerLock();
  firing = false;
  $("#team").classList.add("hidden");
  for (const key of Object.keys(keys)) keys[key] = false;
}
function capturePointer() {
  try {
    const request = canvas.requestPointerLock();
    if (request && typeof request.catch === "function") request.catch(error => {
      console.warn("Could not capture the mouse:", error);
      $("#notice").textContent = "CLICK THE GAME WINDOW TO CAPTURE THE MOUSE";
      noticeUntil = performance.now() + 4000;
    });
  } catch (error) {
    console.warn("Could not capture the mouse:", error);
    $("#notice").textContent = "COULD NOT CAPTURE THE MOUSE";
    noticeUntil = performance.now() + 4000;
  }
}
$("#settings-open").addEventListener("click", () => { releasePointer(); $("#settings").classList.remove("hidden"); });
$("#settings-close").addEventListener("click", () => { $("#settings").classList.add("hidden"); });
$("#leave").addEventListener("click", () => {
  if (window.confirm("Leave this lobby? The run ends if you are the last player.")) location.reload();
});

function connectionError(status, message) {
  $("#connection").textContent = status;
  setJoinButtons(true);
  $("#connection-error").textContent = message;
  $("#connection-error").classList.remove("hidden");
}
function setJoinButtons(disabled) {
  for (const selector of ["#solo", "#create", "#join"]) $(selector).disabled = disabled;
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
    $("#connection").textContent = "MEADOW ONLINE";
    $("#connection-error").classList.add("hidden");
    setJoinButtons(false);
  });
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.type === "welcome") {
      id = message.id; joined = true; solo = message.solo; angle = 0; pitch = 0; lastInventory = {};
      setWorld(message);
      lastThreat = 0;
      $("#current-lobby").textContent = message.code;
      $("#room-code").value = message.code;
      $("#landing").classList.add("hidden");
      $("#landing-footer").classList.add("hidden");
      $("#leave").classList.remove("hidden");
    }
    if (message.type === "joinError") {
      setJoinButtons(false);
      $("#connection-error").textContent = message.message;
      $("#connection-error").classList.remove("hidden");
    }
    if (message.type === "lobbyError") {
      $("#lobby-error").textContent = message.message;
      if (state && (state.phase === "won" || state.phase === "lost")) {
        $("#overlay-text").textContent = message.message;
        $("#overlay-button").disabled = false;
      }
    }
    if (message.type === "newRun") {
      setWorld(message);
      state = null; angle = 0; pitch = 0; lastInventory = {}; lastThreat = 0;
      lastHealth = null; lastHits = 0; lastKills = 0; lastShots = 0; lastPhase = null; lastBossWindup = 0;
      lastShot = -Infinity; enemyHits.clear();
      activeCase = 0; clearTimeout(caseTimer);
      $("#case-overlay").classList.add("hidden");
      $("#overlay").classList.add("hidden");
      $("#overlay-button").disabled = false;
    }
    if (message.type === "state") {
      state = { ...message, ...world };
      const me = state.players.find(player => player.id === id);
      if (me && joined) {
        const now = performance.now(), present = new Set();
        for (const enemy of state.enemies) {
          present.add(enemy.id);
          const previous = enemyHits.get(enemy.id);
          if (!previous || enemy.hitSeq > previous.seq) enemyHits.set(enemy.id, { seq: enemy.hitSeq, until: enemy.hitSeq ? now + 180 : 0 });
        }
        for (const enemyId of enemyHits.keys()) if (!present.has(enemyId)) enemyHits.delete(enemyId);
        updateHud(me);
      }
    }
  });
  socket.addEventListener("close", () => {
    connectionError("MEADOW OFFLINE", "Could not connect to the multiplayer server. Check its URL and that it is running. For a private server, also check your VPN connection and access.");
    if (joined) {
      releasePointer();
      clearTimeout(caseTimer);
      $("#waiting-room").classList.add("hidden");
      $("#case-overlay").classList.add("hidden");
      $("#overlay-title").textContent = "CONNECTION LOST";
      $("#overlay-text").textContent = "The connection to the meadow was lost.";
      $("#overlay-button").textContent = "RECONNECT ✦";
      $("#overlay-button").classList.remove("hidden");
      $("#overlay-button").disabled = false;
      $("#overlay").classList.remove("hidden");
    }
  });
}
connect();
function setWorld(message) {
  world = { map: message.map, terrain: message.terrain };
  terrainFaces = makeTerrainFaces(world);
}
function join(mode) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  startAudio();
  setJoinButtons(true);
  $("#connection-error").classList.add("hidden");
  socket.send(JSON.stringify({ type: "join", mode, name: $("#name").value, code: mode === "join" ? $("#lobby-code").value : "" }));
}
$("#join-form").addEventListener("submit", event => {
  event.preventDefault();
  join("join");
});
$("#solo").addEventListener("click", () => join("solo"));
$("#create").addEventListener("click", () => join("create"));
$("#ready").addEventListener("click", () => {
  const me = state && state.players.find(player => player.id === id);
  if (me && state.phase === "lobby" && socket && socket.readyState === WebSocket.OPEN) {
    $("#lobby-error").textContent = "";
    socket.send(JSON.stringify({ type: "ready", ready: !me.ready }));
  }
});
$("#start").addEventListener("click", () => {
  if (socket && socket.readyState === WebSocket.OPEN) {
    $("#lobby-error").textContent = "";
    socket.send(JSON.stringify({ type: "start" }));
  }
});
$("#copy-code").addEventListener("click", async () => {
  const input = $("#room-code");
  input.focus(); input.select();
  $("#copy-status").textContent = "Code selected. Press Ctrl+C to copy.";
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(input.value);
      $("#copy-status").textContent = "Code copied!";
      return;
    } catch (error) {
      console.warn("Could not copy lobby code:", error);
    }
  }
});
$("#overlay-button").addEventListener("click", () => {
  if (!socket || socket.readyState !== WebSocket.OPEN) { location.reload(); return; }
  socket.send(JSON.stringify({ type: "restart" }));
  $("#overlay-button").disabled = true;
});
document.addEventListener("keydown", event => {
  if (event.code === "Tab" && joined && state && ["playing", "boss"].includes(state.phase) &&
      $("#settings").classList.contains("hidden")) {
    event.preventDefault();
    $("#team").classList.remove("hidden");
    return;
  }
  if (!joined || document.pointerLockElement !== canvas) return;
  if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(event.code)) event.preventDefault();
  const wasPressed = keys[event.code];
  keys[event.code] = true;
  if (event.code === "Space" && !wasPressed) sendInput();
});
document.addEventListener("keyup", event => {
  keys[event.code] = false;
  if (event.code === "Space") sendInput();
  if (event.code === "Tab") $("#team").classList.add("hidden");
});
window.addEventListener("blur", () => { for (const key of Object.keys(keys)) keys[key] = false; firing = false; $("#team").classList.add("hidden"); });
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement !== canvas) {
    firing = false;
    $("#team").classList.add("hidden");
    for (const key of Object.keys(keys)) keys[key] = false;
  }
});
document.addEventListener("mousemove", event => {
  if (document.pointerLockElement === canvas) {
    const sensitivity = settings.sensitivity * 0.0005;
    angle += event.movementX * sensitivity;
    pitch = Math.max(-1.45, Math.min(1.45, pitch - event.movementY * sensitivity));
  }
});
document.addEventListener("mousedown", event => {
  if (!joined || event.button !== 0 || event.target !== canvas || !state ||
    !["playing", "boss"].includes(state.phase) || !$("#settings").classList.contains("hidden")) return;
  if (document.pointerLockElement !== canvas) { startAudio(); capturePointer(); }
  else firing = true;
});
document.addEventListener("mouseup", event => { if (event.button === 0) firing = false; });
function sendInput() {
  if (!joined || !socket || socket.readyState !== WebSocket.OPEN) return;
  const active = document.pointerLockElement === canvas && state && ["playing", "boss"].includes(state.phase);
  const movement = settings.movement === "wasd" ? ["KeyW", "KeyS", "KeyA", "KeyD"] : ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  socket.send(JSON.stringify({ type: "input", angle, pitch, forward: !!active && !!keys[movement[0]], back: !!active && !!keys[movement[1]],
    left: !!active && !!keys[movement[2]], right: !!active && !!keys[movement[3]], shoot: !!active && firing, jump: !!active && !!keys.Space }));
}
setInterval(sendInput, 1000 / 30);

function showCase(me) {
  const caseNumber = state.completedCases + 1;
  const caseKey = state.caseKind === "initial" ? "opening" : `timed-${caseNumber}`;
  if (activeCase !== caseKey) {
    activeCase = caseKey;
    clearTimeout(caseTimer);
    releasePointer();
    sound(740, 0.25);
    $("#case-overlay").classList.remove("hidden");
    $("#case-title").textContent = state.caseKind === "initial" ? "YOUR FIRST MAGIC CASE!" : `MAGIC CASE ${caseNumber}!`;
    $("#case-result").replaceChildren();
    $("#case-reel").replaceChildren();
    $("#case-collect").classList.toggle("hidden", !me.alive);
    $("#case-collect").disabled = true;
    $("#case-collect").textContent = "SPINNING...";
    $("#case-text").textContent = me.alive ? "A magical surprise for every pony!" : "Your teammates are opening their cases.";
    const reel = $("#case-reel");
    reel.style.transition = "none";
    reel.style.transform = "translateX(0)";
    if (me.alive && me.pendingReward) {
      const reward = me.pendingReward, types = Object.keys(itemInfo), winningIndex = 24;
      for (let i = 0; i <= winningIndex + 2; i++) {
        const type = i === winningIndex ? reward : types[Math.floor(Math.random() * types.length)];
        const card = document.createElement("div"), icon = document.createElement("b"), name = document.createElement("span");
        card.className = "case-item"; card.style.borderColor = itemInfo[type].color;
        icon.textContent = "✦"; icon.style.color = itemInfo[type].color;
        name.textContent = itemInfo[type].name;
        card.append(icon, name); reel.append(card);
      }
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (activeCase !== caseKey) return;
        reel.style.transition = "transform 4s cubic-bezier(.12,.7,.12,1)";
        reel.style.transform = `translateX(${$(".case-window").clientWidth / 2 - (winningIndex * 140 + 65)}px)`;
      }));
      caseTimer = setTimeout(() => {
        if (activeCase !== caseKey || !state || state.phase !== "case") return;
        const title = document.createElement("span"), detail = document.createElement("small");
        title.textContent = itemInfo[reward].name;
        detail.textContent = itemInfo[reward].description;
        $("#case-result").replaceChildren(title, detail);
        $("#case-collect").disabled = false;
        $("#case-collect").textContent = "COLLECT REWARD ✦";
        sound(880, 0.2);
      }, 4200);
    }
  }
  const waiting = state.players.filter(player => player.alive && player.pendingReward).length;
  $("#case-wait").textContent = `${waiting} ${waiting === 1 ? "pony" : "ponies"} still opening a case.`;
}

$("#case-collect").addEventListener("click", () => {
  if (!socket || socket.readyState !== WebSocket.OPEN || !state || state.phase !== "case") return;
  socket.send(JSON.stringify({ type: "collect" }));
  $("#case-collect").disabled = true;
  $("#case-collect").textContent = "WAITING FOR THE TEAM...";
});

function updateHud(me) {
  const inLobby = state.phase === "lobby";
  document.body.classList.toggle("in-run", !inLobby);
  $("#waiting-room").classList.toggle("hidden", !inLobby);
  $("#hud").classList.toggle("hidden", inLobby);
  if (inLobby) {
    if (lastPhase !== "lobby") releasePointer();
    $("#room-players").replaceChildren();
    for (const player of state.players) {
      const row = document.createElement("div"), name = document.createElement("span"), ready = document.createElement("strong");
      name.textContent = `${player.name}${player.id === id ? " (YOU)" : ""}${player.id === state.hostId ? " ✦ HOST" : ""}`;
      ready.textContent = player.ready ? "READY" : "NOT READY";
      row.append(name, ready); $("#room-players").append(row);
    }
    const host = state.hostId === id;
    $("#ready").textContent = me.ready ? "CANCEL READY" : "I'M READY";
    $("#start").classList.toggle("hidden", !host);
    $("#start").disabled = !state.players.every(player => player.ready);
    $("#room-status").textContent = host ? "Start when every pony is ready." : "Waiting for the host to start.";
    lastPhase = state.phase;
    return;
  }
  $("#threat").textContent = `LEVEL ${String(state.threat).padStart(2, "0")}`;
  const seconds = Math.max(0, Math.ceil(900 - state.elapsed));
  $("#elapsed").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  $("#remaining").textContent = String(state.enemies.filter(enemy => !enemy.dead).length).padStart(2, "0");
  $("#health").textContent = Math.ceil(me.health);
  $("#max-health").textContent = `/ ${me.stats.maxHealth}`;
  $("#health-bar").style.width = `${100 * me.health / me.stats.maxHealth}%`;
  $("#stats").textContent = `SPD ${me.stats.speed.toFixed(1)}  /  RATE ${me.stats.fireRate.toFixed(1)}  /  DMG ${me.stats.damage}`;
  $("#inventory").textContent = Object.entries(me.inventory).map(([type, count]) => `${itemInfo[type].name} ×${count}`).join("  ·  ") || "NO MAGIC YET";
  for (const [type, count] of Object.entries(me.inventory)) {
    if (count > (lastInventory[type] || 0)) {
      $("#notice").textContent = `${itemInfo[type].name.toUpperCase()}  /  ${itemInfo[type].description.toUpperCase()}`;
      noticeUntil = performance.now() + 2500;
    }
  }
  lastInventory = { ...me.inventory };
  if (lastThreat && state.threat > lastThreat) {
    $("#notice").textContent = `MEADOW MAYHEM  /  THREAT LEVEL ${state.threat}`;
    noticeUntil = performance.now() + 2500;
  }
  lastThreat = state.threat;
  if (lastHealth !== null && me.health < lastHealth) {
    $("#damage-flash").classList.add("active");
    setTimeout(() => $("#damage-flash").classList.remove("active"), 180);
    sound(160, 0.16);
  }
  if (me.hits > lastHits) {
    $("#crosshair").classList.add("hit");
    setTimeout(() => $("#crosshair").classList.remove("hit"), 180);
    sound(620);
  }
  if (me.shots > lastShots) { lastShot = performance.now(); sound(390, 0.045); }
  if (me.kills > lastKills) {
    $("#notice").textContent = "ENEMY BONKED! ✦";
    noticeUntil = performance.now() + 1000;
  }
  lastHealth = me.health; lastHits = me.hits; lastKills = me.kills; lastShots = me.shots;
  const boss = state.enemies.find(enemy => enemy.type === "boss");
  $("#boss-panel").classList.toggle("hidden", !boss);
  if (boss) $("#boss-health").style.width = `${Math.max(0, 100 * boss.health / boss.maxHealth)}%`;
  $("#boss-warning").classList.toggle("hidden", !boss || boss.windup <= 0 || Math.hypot(me.x - boss.x, me.y - boss.y) > 4);
  if (boss && boss.windup > 0 && lastBossWindup <= 0) sound(120, 0.4);
  lastBossWindup = boss ? boss.windup : 0;
  if (state.phase === "boss" && lastPhase !== "boss") {
    $("#notice").textContent = "THE GIANT COOKIE HAS ARRIVED!";
    noticeUntil = performance.now() + 4000;
    sound(220, 0.5);
  }
  $("#team").replaceChildren();
  const title = document.createElement("div");
  title.className = "micro"; title.textContent = "YOUR STATS";
  $("#team").append(title);
  for (const text of [
    `HEALTH  ${Math.ceil(me.health)} / ${me.stats.maxHealth}`,
    `MOVE SPEED  ${me.stats.speed.toFixed(2)}`,
    `DAMAGE  ${me.stats.damage}`,
    `FIRE RATE  ${me.stats.fireRate.toFixed(2)} / SEC`,
    `ITEMS  ${Object.entries(me.inventory).map(([type, count]) => `${itemInfo[type].name} ×${count}`).join(" · ") || "NONE"}`
  ]) {
    const row = document.createElement("div"); row.textContent = text; $("#team").append(row);
  }
  const teamTitle = document.createElement("div");
  teamTitle.className = "micro team-heading"; teamTitle.textContent = "PONIES IN THE MEADOW";
  $("#team").append(teamTitle);
  for (const player of state.players) {
    const row = document.createElement("div");
    row.textContent = `${player.name}${player.id === id ? " (YOU)" : ""}  —  ${player.alive ? `${Math.ceil(player.health)} HP` : "FALLEN"}  /  ${player.kills} KILLS`;
    $("#team").append(row);
  }
  if (state.phase === "case") showCase(me);
  else if (activeCase) {
    activeCase = 0; clearTimeout(caseTimer);
    $("#case-overlay").classList.add("hidden");
    if (state.phase === "playing" || state.phase === "boss") {
      $("#notice").textContent = "CLICK THE MEADOW TO RESUME";
      noticeUntil = performance.now() + 3000;
    }
  }
  if (state.phase === "won" || state.phase === "lost" || !me.alive) {
    if (lastPhase !== state.phase || $("#overlay").classList.contains("hidden")) releasePointer();
    const ended = state.phase === "won" || state.phase === "lost";
    $("#overlay-title").textContent = state.phase === "won" ? "SWEET VICTORY!" : state.phase === "lost" ? "THE MEADOW FELL" : "PONY DOWN!";
    $("#overlay-text").textContent = state.phase === "won" ? "Your team defeated the giant cookie!" : state.phase === "lost"
      ? "Every pony is down. Round up your team for another run." : "Your teammates are still fighting. Wait for the run to end.";
    const canRestart = ended && state.hostId === id;
    if (ended && !canRestart) $("#overlay-text").textContent += " Waiting for the host to restart.";
    $("#overlay-button").classList.toggle("hidden", !canRestart);
    $("#overlay-button").textContent = solo ? "PLAY AGAIN ✦" : "RETURN TO LOBBY ✦";
    $("#overlay").classList.remove("hidden");
  } else $("#overlay").classList.add("hidden");
  lastPhase = state.phase;
}

function makeTerrainFaces(world) {
  const faces = [], terrain = world.terrain, limit = world.map.length - 1;
  const vertex = (x, y, extra = 0) => ({ x, y, z: terrain[y][x] + extra });
  const coordinates = [];
  for (let i = 1; i < limit; i += 2) coordinates.push(i);
  coordinates.push(limit);
  for (let yi = 0; yi < coordinates.length - 1; yi++) for (let xi = 0; xi < coordinates.length - 1; xi++) {
    const x = coordinates[xi], y = coordinates[yi], nextX = coordinates[xi + 1], nextY = coordinates[yi + 1];
    const a = vertex(x, y), b = vertex(nextX, y), c = vertex(nextX, nextY), d = vertex(x, nextY);
    const shade = Math.round(80 + (a.z + c.z) * 5 + ((x * 17 + y * 31) % 10));
    faces.push({ vertices: [a, b, c], color: `rgb(${shade},${shade + 42},${shade + 12})` });
    faces.push({ vertices: [a, c, d], color: `rgb(${shade + 4},${shade + 30},${shade + 10})` });
    if ((x * 29 + y * 17) % 31 === 0) {
      const flower = (dx, dy) => ({ x: x + dx, y: y + dy, z: terrainHeight(terrain, x + dx, y + dy) + 0.035 });
      faces.push({ vertices: [flower(0.35, 0.35), flower(0.65, 0.4), flower(0.47, 0.67)],
        color: (x + y) % 2 ? "#f5b5d2" : "#f8df99" });
    }
  }
  for (let i = 0; i < coordinates.length - 1; i++) {
    const current = coordinates[i], next = coordinates[i + 1];
    for (const [a, b] of [[[current, 1], [next, 1]], [[current, limit], [next, limit]],
      [[1, current], [1, next]], [[limit, current], [limit, next]]]) {
      const bottomA = vertex(...a), bottomB = vertex(...b);
      const topA = vertex(...a, 2.5), topB = vertex(...b, 2.5);
      faces.push({ vertices: [bottomA, bottomB, topB], color: "#87799f" });
      faces.push({ vertices: [bottomA, topB, topA], color: "#766991" });
    }
  }
  return faces;
}

function drawScene(view, time) {
  const w = canvas.width, h = canvas.height, focal = w / (2 * Math.tan(settings.fov * Math.PI / 360));
  const eye = terrainHeight(state.terrain, view.x, view.y) + view.z + 0.8;
  const cos = Math.cos(view.angle), sin = Math.sin(view.angle);
  const cosPitch = Math.cos(view.pitch), sinPitch = Math.sin(view.pitch);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#9d9ed2"); sky.addColorStop(0.7, "#efd1df"); sky.addColorStop(1, "#c2cfb8");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

  function camera(point) {
    const dx = point.x - view.x, dy = point.y - view.y, dz = point.z - eye;
    const forward = dx * cos + dy * sin;
    return { x: -dx * sin + dy * cos, y: dz * cosPitch - forward * sinPitch, z: forward * cosPitch + dz * sinPitch };
  }
  function project(point) {
    return { x: w / 2 + focal * point.x / point.z, y: h / 2 - focal * point.y / point.z };
  }
  function clipNear(vertices) {
    const result = [], near = 0.15;
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i], b = vertices[(i + 1) % vertices.length];
      if (a.z >= near) result.push(a);
      if ((a.z >= near) !== (b.z >= near)) {
        const t = (near - a.z) / (b.z - a.z);
        result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: near });
      }
    }
    return result;
  }

  const shapes = [];
  const viewDistance = { low: 18, medium: 25, high: 36 }[settings.graphics];
  for (const face of terrainFaces) {
    if (Math.hypot(face.vertices[0].x - view.x, face.vertices[0].y - view.y) > viewDistance) continue;
    const vertices = clipNear(face.vertices.map(camera));
    if (vertices.length < 3) continue;
    const points = vertices.map(project);
    if (points.every(point => point.x < 0) || points.every(point => point.x > w) ||
      points.every(point => point.y < 0) || points.every(point => point.y > h)) continue;
    shapes.push({ depth: vertices.reduce((sum, point) => sum + point.z, 0) / vertices.length, points, color: face.color });
  }
  const sprites = [
    ...state.enemies.map(entity => ({ ...entity, kind: "enemy" })),
    ...state.players.filter(player => player.id !== id && player.alive).map(entity => ({ ...entity, kind: "player" }))
  ];
  for (const sprite of sprites) {
    const ground = terrainHeight(state.terrain, sprite.x, sprite.y) + (sprite.z || 0);
    const height = sprite.kind === "player" ? 1.5 : sprite.size;
    const bottom = camera({ x: sprite.x, y: sprite.y, z: ground + 0.1 });
    const top = camera({ x: sprite.x, y: sprite.y, z: ground + height });
    if (bottom.z <= 0.15 || top.z <= 0.15) continue;
    const a = project(top), b = project(bottom);
    const spriteHeight = b.y - a.y, spriteWidth = spriteHeight * (sprite.type === "boss" ? 0.9 : 100 / 140);
    if (spriteHeight <= 0 || a.x + spriteWidth < 0 || a.x - spriteWidth > w) continue;
    shapes.push({ depth: (bottom.z + top.z) / 2, sprite, x: (a.x + b.x) / 2 - spriteWidth / 2,
      y: a.y, width: spriteWidth, height: spriteHeight });
  }
  shapes.sort((a, b) => b.depth - a.depth);
  for (const shape of shapes) {
    if (shape.sprite) {
      const sprite = shape.sprite;
      const walk = sprite.moving && !sprite.dead ? Math.sin(time / 130 + sprite.id) : 0;
      const death = sprite.dead ? Math.max(0, Math.min(1, 1 - sprite.deathRemaining / 0.8)) : 0;
      ctx.save();
      ctx.translate(shape.x + shape.width / 2, shape.y + shape.height);
      ctx.rotate(walk * 0.06 + death * 1.05);
      ctx.translate(0, -Math.abs(walk) * shape.height * 0.025);
      ctx.scale(1 + Math.abs(walk) * 0.025, 1 - death * 0.35);
      ctx.globalAlpha = 1 - death * 0.8;
      if (enemyHits.get(sprite.id)?.until > time && sprite.kind === "enemy") ctx.filter = "brightness(2)";
      ctx.drawImage(getSprite(sprite), -shape.width / 2, -shape.height, shape.width, shape.height);
      ctx.restore();
      if (sprite.kind === "enemy" && !sprite.dead && sprite.type !== "boss" && sprite.health < sprite.maxHealth) {
        ctx.fillStyle = "rgba(36,20,45,.8)"; ctx.fillRect(shape.x, shape.y - 7, shape.width, 4);
        ctx.fillStyle = "#ffb5d1"; ctx.fillRect(shape.x, shape.y - 7, shape.width * Math.max(0, shape.sprite.health / shape.sprite.maxHealth), 4);
      }
    }
    else {
      ctx.fillStyle = shape.color; ctx.beginPath();
      ctx.moveTo(shape.points[0].x, shape.points[0].y);
      for (const point of shape.points.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.closePath(); ctx.fill();
    }
  }
  if (joined && state.phase !== "lobby") drawWeapon(w, h, time);
  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.12, w / 2, h / 2, w * 0.7);
  vignette.addColorStop(0, "rgba(0,0,0,0)"); vignette.addColorStop(1, "rgba(37,18,53,.28)");
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
}

function getSprite(sprite) {
  const key = sprite.kind === "enemy" ? sprite.type : sprite.kind;
  if (spriteCache[key]) return spriteCache[key];
  const spriteCanvas = document.createElement("canvas");
  spriteCanvas.width = 100; spriteCanvas.height = 140;
  const s = spriteCanvas.getContext("2d");
  if (sprite.kind === "enemy") { s.scale(1, 1.2); s.translate(0, -10); }
  if (sprite.type === "boss") {
    s.fillStyle = "#f4e3cc"; s.beginPath(); s.ellipse(50, 76, 46, 48, 0, 0, Math.PI * 2); s.fill();
    s.fillStyle = "#51302d"; s.beginPath(); s.ellipse(50, 68, 46, 49, 0, 0, Math.PI * 2); s.fill();
    s.fillStyle = "#7a4740"; s.beginPath(); s.ellipse(50, 65, 37, 39, 0, 0, Math.PI * 2); s.fill();
    s.strokeStyle = "#a36a5b"; s.lineWidth = 3; s.stroke();
    s.fillStyle = "#f5dac6"; s.fillRect(27, 55, 10, 7); s.fillRect(63, 55, 10, 7);
    s.fillStyle = "#2c1b27"; s.fillRect(31, 57, 4, 5); s.fillRect(67, 57, 4, 5);
    s.strokeStyle = "#2c1b27"; s.lineWidth = 3; s.beginPath(); s.arc(50, 75, 12, 0.15, Math.PI - 0.15); s.stroke();
    for (const [x, y] of [[50, 32], [27, 40], [73, 40], [25, 82], [75, 82], [50, 98]]) {
      s.fillStyle = "#51302d"; s.beginPath(); s.arc(x, y, 4, 0, Math.PI * 2); s.fill();
    }
  } else if (sprite.kind === "enemy") {
    const color = { sprout: "#a9d894", cloud: "#a6cde8", brute: "#ba86be" }[sprite.type];
    s.fillStyle = color; s.beginPath(); s.ellipse(50, 76, 36, 49, 0, 0, Math.PI * 2); s.fill();
    s.beginPath(); s.moveTo(20, 46); s.lineTo(25, 15); s.lineTo(43, 35); s.lineTo(65, 34); s.lineTo(78, 13); s.lineTo(82, 50); s.fill();
    s.fillStyle = "#412c54"; s.beginPath(); s.ellipse(36, 64, 5, 7, 0, 0, Math.PI * 2); s.ellipse(64, 64, 5, 7, 0, 0, Math.PI * 2); s.fill();
    s.fillStyle = "#f2a5c4"; s.fillRect(24, 76, 10, 4); s.fillRect(66, 76, 10, 4);
    if (sprite.type === "brute") { s.fillStyle = "#efd59e"; s.beginPath(); s.moveTo(42, 34); s.lineTo(50, 4); s.lineTo(58, 34); s.fill(); }
  } else {
    s.fillStyle = "#f2b1d0"; s.beginPath(); s.ellipse(50, 80, 34, 36, 0, 0, Math.PI * 2); s.fill();
    s.beginPath(); s.arc(53, 37, 22, 0, Math.PI * 2); s.fill();
    s.beginPath(); s.moveTo(36, 25); s.lineTo(38, 4); s.lineTo(50, 20); s.moveTo(57, 20); s.lineTo(70, 5); s.lineTo(70, 30); s.fill();
    s.fillStyle = "#b98cda"; s.fillRect(19, 62, 12, 54); s.fillRect(25, 106, 13, 30); s.fillRect(61, 106, 13, 30);
    s.fillStyle = "#463253"; s.fillRect(54, 35, 5, 7);
  }
  spriteCache[key] = spriteCanvas;
  return spriteCanvas;
}

function drawWeapon(w, h, time) {
  const bob = (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight) && document.pointerLockElement === canvas ? Math.sin(time / 150) * 3 : 0;
  const age = time - lastShot, recoil = Math.max(0, 1 - age / 220);
  ctx.save(); ctx.translate(w / 2, h + bob + recoil * 12);
  if (age >= 0 && age < 90) {
    ctx.fillStyle = "rgba(255,235,172,.92)"; ctx.beginPath();
    ctx.moveTo(0, -h * .44); ctx.lineTo(8, -h * .32); ctx.lineTo(26, -h * .35);
    ctx.lineTo(13, -h * .28); ctx.lineTo(0, -h * .3); ctx.lineTo(-13, -h * .28);
    ctx.lineTo(-26, -h * .35); ctx.lineTo(-8, -h * .32); ctx.fill();
  }
  ctx.fillStyle = "#4c315e"; ctx.beginPath(); ctx.moveTo(-54, 0); ctx.lineTo(-36, -h * .16);
  ctx.lineTo(-21, -h * .2); ctx.lineTo(-15, -h * .3); ctx.lineTo(15, -h * .3);
  ctx.lineTo(21, -h * .2); ctx.lineTo(36, -h * .16); ctx.lineTo(54, 0); ctx.fill();
  ctx.fillStyle = "#9c6eae"; ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(-24, -h * .15);
  ctx.lineTo(24, -h * .15); ctx.lineTo(34, 0); ctx.fill();
  ctx.fillStyle = "#e9a1ce"; ctx.fillRect(-11, -h * .29, 22, h * .15);
  ctx.fillStyle = "#ffe6b4"; ctx.fillRect(-3, -h * .27, 6, h * .08);
  ctx.fillStyle = "#33253e"; ctx.fillRect(-13, -h * .31, 26, h * .025);
  ctx.fillStyle = "#ffd99c"; ctx.beginPath(); ctx.arc(0, -h * .105, 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#d9bce2"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-24, -h * .12); ctx.lineTo(-17, -h * .04); ctx.moveTo(24, -h * .12); ctx.lineTo(17, -h * .04); ctx.stroke();
  ctx.restore();
}

function drawMap(me) {
  const scale = mapCanvas.width / 22;
  const left = me.x - 11, top = me.y - 11;
  mapCtx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  for (let y = Math.max(0, Math.floor(top)); y < Math.min(state.map.length, Math.ceil(top + 22)); y++)
    for (let x = Math.max(0, Math.floor(left)); x < Math.min(state.map[y].length, Math.ceil(left + 22)); x++) {
    const height = state.terrain[y][x];
    const shade = Math.max(25, Math.min(115, Math.round(45 + height * 15)));
    mapCtx.fillStyle = state.map[y][x] ? "#25392b" : `rgb(${shade},${shade + 20},${shade - 5})`;
    mapCtx.fillRect((x - left) * scale, (y - top) * scale, scale, scale);
  }
  for (const enemy of state.enemies) {
    if (enemy.dead) continue;
    if (Math.abs(enemy.x - me.x) > 11 || Math.abs(enemy.y - me.y) > 11) continue;
    mapCtx.fillStyle = enemy.type === "boss" ? "#ffd78f" : "#ff9bb5";
    mapCtx.fillRect((enemy.x - left) * scale - 2, (enemy.y - top) * scale - 2, enemy.type === "boss" ? 6 : 3, enemy.type === "boss" ? 6 : 3);
  }
  for (const player of state.players.filter(p => p.alive)) {
    mapCtx.fillStyle = player.id === id ? "#d8efa6" : "#8ccfc0";
    mapCtx.beginPath(); mapCtx.arc((player.x - left) * scale, (player.y - top) * scale, 2.5, 0, Math.PI * 2); mapCtx.fill();
  }
  mapCtx.strokeStyle = "#fff6ed"; mapCtx.beginPath(); mapCtx.moveTo((me.x - left) * scale, (me.y - top) * scale);
  mapCtx.lineTo((me.x + Math.cos(angle) * 0.8 - left) * scale, (me.y + Math.sin(angle) * 0.8 - top) * scale); mapCtx.stroke();
}

function render(time) {
  const resolution = { low: 480, medium: 640, high: 800 }[settings.graphics];
  const width = Math.min(resolution, Math.max(320, Math.floor(window.innerWidth / 2) * 2));
  const height = Math.round(width * window.innerHeight / window.innerWidth);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  if (state) {
    const me = state.players.find(player => player.id === id);
    const view = me && joined ? { ...me, angle, pitch } : { x: 1.5, y: 1.5, z: 0, pitch: 0, angle: Math.sin(time / 8000) * 0.35 };
    drawScene(view, time);
    if (me && joined) drawMap(me);
  }
  if (time > noticeUntil) $("#notice").textContent = "";
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
