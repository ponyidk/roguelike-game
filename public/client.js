const canvas = document.querySelector("#world");
const ctx = canvas.getContext("2d");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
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
const enemyModels = Object.fromEntries(["sprout", "cloud", "brute", "miniboss", "boss"].map(type =>
  [type, { detailed: createEnemyModel(type), simplified: createEnemyModel(type, true) }]));
let state = null, id = null, joined = false, solo = false, angle = 0, pitch = 0, firing = false, lastShot = -Infinity, lastInventory = {}, noticeUntil = 0;
let world = null, terrainFaces = [], lastThreat = 0;
let lastHealth = null, lastHits = 0, lastKills = 0, lastShots = 0, lastPhase = null, lastBossWindup = 0, activeCase = 0, caseTimer = null;
let pointerWasLocked = false, ignorePointerUnlock = false, pauseOpenedAt = 0, settingsFromPause = false;
const enemyHits = new Map();
const shrineStates = new Map(), minibossStates = new Map(), minibossWindups = new Map(), teammateStates = new Map();
let lastReviveSeq = 0, lastReviveTarget = null, lastReviveStep = 0;
let audioContext = null, musicStarting = false;
let socket = null;
let incompatibleServer = false;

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
  if (document.pointerLockElement === canvas) { ignorePointerUnlock = true; document.exitPointerLock(); }
  firing = false;
  $("#team").classList.add("hidden");
  for (const key of Object.keys(keys)) keys[key] = false;
}
function openPauseMenu() {
  if (!joined || !state || !["playing", "boss"].includes(state.phase)) return;
  releasePointer();
  pauseOpenedAt = performance.now();
  $("#pause-menu").classList.remove("hidden");
  $("#resume").focus({ preventScroll: true });
}
function closePauseMenu(capture) {
  $("#pause-menu").classList.add("hidden");
  if (state && state.players.some(player => player.id === id && player.alive)) {
    if (capture) capturePointer();
    else { $("#notice").textContent = "CLICK THE MEADOW TO RESUME"; noticeUntil = performance.now() + 3000; }
  }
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
$("#settings-open").addEventListener("click", () => { settingsFromPause = false; releasePointer(); $("#settings").classList.remove("hidden"); });
$("#settings-close").addEventListener("click", () => {
  $("#settings").classList.add("hidden");
  if (settingsFromPause) { settingsFromPause = false; openPauseMenu(); }
});
$("#leave").addEventListener("click", () => {
  if (window.confirm("Leave this lobby? The run ends if you are the last player.")) location.reload();
});
$("#resume").addEventListener("click", () => closePauseMenu(true));
$("#pause-settings").addEventListener("click", () => {
  settingsFromPause = true; $("#pause-menu").classList.add("hidden"); $("#settings").classList.remove("hidden");
});
$("#pause-leave").addEventListener("click", () => $("#leave").click());

function connectionError(status, message) {
  $("#connection").textContent = status;
  setJoinButtons(true);
  $("#connection-error").textContent = message;
  $("#connection-error").classList.remove("hidden");
}
function setJoinButtons(disabled) {
  for (const selector of ["#solo", "#create", "#join"]) $(selector).disabled = disabled;
}

function supportsGameState(message) {
  const rules = message.interactionRules;
  return Array.isArray(message.shrines) && rules && typeof rules === "object" &&
    ["reviveDuration", "reviveRadius", "shrineDuration", "shrineRadius"]
      .every(key => Number.isFinite(rules[key]) && rules[key] > 0);
}

function showIncompatibleServer() {
  incompatibleServer = true;
  joined = false; state = null; world = null;
  releasePointer();
  document.body.classList.remove("in-run");
  for (const selector of ["#waiting-room", "#hud", "#leave", "#case-overlay", "#overlay", "#pause-menu"]) $(selector).classList.add("hidden");
  $("#landing").classList.remove("hidden");
  $("#landing-footer").classList.remove("hidden");
  const message = "This game server is out of date. The host must stop the old server and restart it from the updated project. Then refresh this page.";
  console.error(message);
  connectionError("SERVER UPDATE REQUIRED", message);
  socket.close(1000, "Incompatible game server");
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
    if (incompatibleServer) return;
    const message = JSON.parse(event.data);
    if (message.type === "welcome") {
      id = message.id; joined = true; solo = message.solo; angle = 0; pitch = 0; lastInventory = {};
      setWorld(message);
      lastThreat = 0;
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
      lastShot = -Infinity; lastReviveSeq = 0; lastReviveTarget = null; lastReviveStep = 0;
      enemyHits.clear(); shrineStates.clear(); minibossStates.clear(); minibossWindups.clear(); teammateStates.clear();
      activeCase = 0; clearTimeout(caseTimer);
      $("#case-overlay").classList.add("hidden");
      $("#overlay").classList.add("hidden");
      $("#overlay-button").disabled = false;
    }
    if (message.type === "state") {
      if (!supportsGameState(message)) { showIncompatibleServer(); return; }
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
    if (incompatibleServer) return;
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
  if (event.code === "Escape" && joined && state && ["playing", "boss"].includes(state.phase)) {
    if (event.repeat) return;
    if (!$("#settings").classList.contains("hidden")) {
      if (settingsFromPause) $("#settings-close").click();
      return;
    }
    if (!$("#pause-menu").classList.contains("hidden")) {
      if (performance.now() - pauseOpenedAt > 250) closePauseMenu(false);
    } else openPauseMenu();
    return;
  }
  if (event.code === "Tab" && joined && state && ["playing", "boss"].includes(state.phase) &&
      $("#settings").classList.contains("hidden") && $("#pause-menu").classList.contains("hidden")) {
    event.preventDefault();
    $("#team").classList.remove("hidden");
    return;
  }
  if (!joined || document.pointerLockElement !== canvas) return;
  if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(event.code)) event.preventDefault();
  const wasPressed = keys[event.code];
  keys[event.code] = true;
  if ((event.code === "Space" || event.code === "KeyE") && !wasPressed) sendInput();
});
document.addEventListener("keyup", event => {
  keys[event.code] = false;
  if (event.code === "Space" || event.code === "KeyE") sendInput();
  if (event.code === "Tab") $("#team").classList.add("hidden");
});
window.addEventListener("blur", () => { for (const key of Object.keys(keys)) keys[key] = false; firing = false; $("#team").classList.add("hidden"); });
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement === canvas) {
    pointerWasLocked = true; ignorePointerUnlock = false;
  } else {
    const showMenu = pointerWasLocked && !ignorePointerUnlock;
    pointerWasLocked = false; ignorePointerUnlock = false;
    firing = false;
    $("#team").classList.add("hidden");
    for (const key of Object.keys(keys)) keys[key] = false;
    if (showMenu && $("#settings").classList.contains("hidden")) openPauseMenu();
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
    !["playing", "boss"].includes(state.phase) || !$("#settings").classList.contains("hidden") ||
    !$("#pause-menu").classList.contains("hidden")) return;
  if (document.pointerLockElement !== canvas) { startAudio(); capturePointer(); }
  else firing = true;
});
document.addEventListener("mouseup", event => { if (event.button === 0) firing = false; });
function sendInput() {
  if (!joined || !socket || socket.readyState !== WebSocket.OPEN) return;
  const active = document.pointerLockElement === canvas && state && ["playing", "boss"].includes(state.phase);
  const movement = settings.movement === "wasd" ? ["KeyW", "KeyS", "KeyA", "KeyD"] : ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  socket.send(JSON.stringify({ type: "input", angle, pitch, forward: !!active && !!keys[movement[0]], back: !!active && !!keys[movement[1]],
    left: !!active && !!keys[movement[2]], right: !!active && !!keys[movement[3]], shoot: !!active && firing,
    jump: !!active && !!keys.Space, interact: !!active && !!keys.KeyE }));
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
  if (!["playing", "boss"].includes(state.phase)) {
    $("#pause-menu").classList.add("hidden");
    settingsFromPause = false;
  }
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
  const seconds = Math.max(0, Math.ceil(900 - state.elapsed));
  const remainingTime = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  $("#health").textContent = Math.ceil(me.health);
  $("#max-health").textContent = `/ ${me.stats.maxHealth}`;
  $("#health-bar").style.width = `${100 * me.health / me.stats.maxHealth}%`;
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
  const danger = state.enemies.find(enemy => !enemy.dead && enemy.windup > 0 &&
    ((enemy.type === "boss" && Math.hypot(me.x - enemy.x, me.y - enemy.y) < 4) ||
      (enemy.type === "miniboss" && Math.hypot(me.x - enemy.x, me.y - enemy.y) < 2.5)));
  $("#boss-warning").classList.toggle("hidden", !danger);
  if (danger) $("#boss-warning").textContent = danger.type === "boss" ? "COOKIE SLAM! MOVE AWAY!" : "GUARDIAN SLAM! MOVE AWAY!";
  if (boss && boss.windup > 0 && lastBossWindup <= 0) sound(120, 0.4);
  lastBossWindup = boss ? boss.windup : 0;
  if (state.phase === "boss" && lastPhase !== "boss") {
    $("#notice").textContent = "THE GIANT COOKIE HAS ARRIVED!";
    noticeUntil = performance.now() + 4000;
    sound(220, 0.5);
  }
  for (const shrine of state.shrines) {
    const previous = shrineStates.get(shrine.id);
    if (previous && !previous.complete && shrine.complete) {
      $("#notice").textContent = `SHRINE BLESSING! ${itemInfo[shrine.reward].name.toUpperCase()} FOR THE TEAM ✦`;
      noticeUntil = performance.now() + 4000; sound(880, 0.35);
    } else if (previous && !previous.active && shrine.active && Math.hypot(me.x - shrine.x, me.y - shrine.y) <= state.interactionRules.shrineRadius + 2) {
      sound(540, 0.18);
    }
    shrineStates.set(shrine.id, { complete: shrine.complete, active: shrine.active });
  }
  for (const enemy of state.enemies.filter(enemy => enemy.type === "miniboss")) {
    const previous = minibossStates.get(enemy.id);
    if (previous === false && enemy.awake) {
      $("#notice").textContent = "MEADOW GUARDIAN AWAKENS! ✦";
      noticeUntil = performance.now() + 3000; sound(180, 0.35);
    }
    minibossStates.set(enemy.id, !!enemy.awake);
    if (enemy.windup > 0 && !(minibossWindups.get(enemy.id) > 0) &&
      Math.hypot(me.x - enemy.x, me.y - enemy.y) < 6) sound(220, 0.3);
    minibossWindups.set(enemy.id, enemy.windup);
  }
  if (me.reviveSeq > lastReviveSeq) {
    $("#notice").textContent = "BACK IN THE MEADOW! ✦";
    noticeUntil = performance.now() + 3000; sound(760, 0.3);
  }
  lastReviveSeq = me.reviveSeq;
  for (const player of state.players.filter(player => player.id !== id)) {
    const previous = teammateStates.get(player.id);
    if (previous !== undefined && previous !== player.alive) {
      $("#notice").textContent = player.alive ? `${player.name.toUpperCase()} WAS REVIVED! ✦` : `${player.name.toUpperCase()} IS DOWN! HOLD E NEAR THEM`;
      noticeUntil = performance.now() + 3500;
      sound(player.alive ? 760 : 200, 0.25);
    }
    teammateStates.set(player.id, player.alive);
  }
  const downed = me.alive && state.players
    .filter(player => !player.alive && Math.hypot(player.x - me.x, player.y - me.y) <= state.interactionRules.reviveRadius)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
  const shrine = me.alive && state.shrines.find(entry => !entry.complete &&
    Math.hypot(entry.x - me.x, entry.y - me.y) <= state.interactionRules.shrineRadius);
  $("#interaction").classList.toggle("hidden", !downed && !shrine);
  if (downed) {
    const progress = me.reviveTarget === downed.id ? Math.round(100 * me.reviveProgress / state.interactionRules.reviveDuration) : 0;
    $("#interaction").textContent = `HOLD E TO REVIVE ${downed.name.toUpperCase()}  ${progress}%`;
  } else if (shrine) {
    $("#interaction").textContent = `SHRINE CHARGING  ${Math.round(100 * shrine.charge / state.interactionRules.shrineDuration)}% · STAY CLOSE`;
  }
  if (me.reviveTarget) {
    const step = Math.floor(me.reviveProgress / state.interactionRules.reviveDuration * 4);
    if (me.reviveTarget !== lastReviveTarget || step > lastReviveStep) sound(500 + step * 70, 0.1);
    lastReviveTarget = me.reviveTarget; lastReviveStep = step;
  } else { lastReviveTarget = null; lastReviveStep = 0; }
  $("#team-details").replaceChildren();
  const title = document.createElement("div");
  title.className = "micro"; title.textContent = "YOUR ADVENTURE";
  $("#team-details").append(title);
  for (const text of [
    `THREAT ${state.threat}  ·  COOKIE IN ${remainingTime}  ·  ${state.enemies.filter(enemy => !enemy.dead).length} ENEMIES`,
    `HEALTH  ${Math.ceil(me.health)} / ${me.stats.maxHealth}`,
    `MOVE SPEED  ${me.stats.speed.toFixed(2)}`,
    `DAMAGE  ${me.stats.damage}`,
    `FIRE RATE  ${me.stats.fireRate.toFixed(2)} / SEC`,
    "ABILITY  STAR SPARK · HOLD LEFT CLICK TO FIRE",
    `SHRINES  ${state.shrines.filter(entry => entry.complete).length} / ${state.shrines.length} CHARGED`,
    ...Object.entries(me.inventory).map(([type, count]) => `${itemInfo[type].name} ×${count} · ${itemInfo[type].description}`),
    ...(Object.keys(me.inventory).length ? [] : ["ITEMS  NONE YET"]),
    "SPACE JUMP · HOLD E REVIVE · ESC MENU"
  ]) {
    const row = document.createElement("div"); row.textContent = text; $("#team-details").append(row);
  }
  const teamTitle = document.createElement("div");
  teamTitle.className = "micro team-heading"; teamTitle.textContent = "PONIES IN THE MEADOW";
  $("#team-details").append(teamTitle);
  for (const player of state.players) {
    const row = document.createElement("div");
    row.textContent = `${player.name}${player.id === id ? " (YOU)" : ""}  —  ${player.alive ? `${Math.ceil(player.health)} HP` : "DOWN · REVIVABLE"}  /  ${player.kills} KILLS`;
    $("#team-details").append(row);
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
    const rescuer = state.players.find(player => player.reviveTarget === me.id);
    $("#overlay-text").textContent = state.phase === "won" ? "Your team defeated the giant cookie!" : state.phase === "lost"
      ? "Every pony is down. Round up your team for another run." : rescuer
        ? `${rescuer.name} is reviving you: ${Math.round(100 * rescuer.reviveProgress / state.interactionRules.reviveDuration)}%.`
        : "A teammate can hold E near you to revive you.";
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
    const color = (p, q, r) => {
      const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z;
      const vx = r.x - p.x, vy = r.y - p.y, vz = r.z - p.z;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const light = Math.max(0, (-nx * 0.35 - ny * 0.3 + nz * 0.88) / Math.hypot(nx, ny, nz));
      const shade = Math.round(65 + light * 35 + ((x * 17 + y * 31) % 10));
      return `rgb(${shade},${shade + 48},${shade + 19})`;
    };
    faces.push({ vertices: [a, b, c], color: color(a, b, c) });
    faces.push({ vertices: [a, c, d], color: color(a, c, d) });
    if ((x * 29 + y * 17) % 19 === 0) {
      const fx = x + 0.5, fy = y + 0.5, base = terrainHeight(terrain, fx, fy);
      faces.push({ vertices: [{ x: fx - 0.025, y: fy, z: base }, { x: fx + 0.025, y: fy, z: base },
        { x: fx, y: fy, z: base + 0.25 }], color: "#50985a" });
      faces.push({ vertices: [{ x: fx - 0.12, y: fy, z: base + 0.23 }, { x: fx, y: fy, z: base + 0.36 },
        { x: fx + 0.12, y: fy, z: base + 0.23 }, { x: fx, y: fy, z: base + 0.16 }],
      color: (x * 3 + y * 5) % 4 ? "#f7b4d2" : "#ffe294" });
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
  const animationTime = reducedMotion.matches ? 0 : time;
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

  function skyPoint(direction, altitude) {
    const point = camera({ x: view.x + Math.cos(direction) * 100, y: view.y + Math.sin(direction) * 100, z: eye + altitude });
    if (point.z <= 1) return null;
    return { ...project(point), scale: focal / point.z };
  }
  const sun = skyPoint(0.55, 75);
  if (sun && sun.x > -w && sun.x < w * 2 && sun.y > -h && sun.y < h * 2) {
    const radius = Math.min(w * 0.12, sun.scale * 9);
    const glow = ctx.createRadialGradient(sun.x, sun.y, radius * 0.3, sun.x, sun.y, radius * 2.4);
    glow.addColorStop(0, "rgba(255,244,195,.8)"); glow.addColorStop(1, "rgba(255,244,195,0)");
    ctx.fillStyle = glow; ctx.fillRect(sun.x - radius * 2.4, sun.y - radius * 2.4, radius * 4.8, radius * 4.8);
    ctx.fillStyle = "#fff0bc"; ctx.beginPath(); ctx.arc(sun.x, sun.y, radius, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 8; i++) {
    const cloud = skyPoint(i * Math.PI / 4 + 0.15, 30 + (i % 3) * 7);
    if (!cloud || cloud.x < -w * 0.5 || cloud.x > w * 1.5 || cloud.y < -h * 0.5 || cloud.y > h) continue;
    const size = Math.min(w * 0.16, cloud.scale * (10 + i % 3 * 2));
    ctx.fillStyle = "rgba(255,248,249,.42)"; ctx.beginPath();
    ctx.ellipse(cloud.x, cloud.y, size, size * 0.27, 0, 0, Math.PI * 2);
    ctx.ellipse(cloud.x - size * 0.27, cloud.y - size * 0.12, size * 0.4, size * 0.25, 0, 0, Math.PI * 2);
    ctx.ellipse(cloud.x + size * 0.2, cloud.y - size * 0.15, size * 0.35, size * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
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
    shapes.push({ depth: vertices.reduce((sum, point) => sum + point.z, 0) / vertices.length, points, color: face.color, terrain: true });
  }
  function addWorldShape(worldVertices, color, alpha = 1) {
    const vertices = clipNear(worldVertices.map(camera));
    if (vertices.length < 3) return;
    const points = vertices.map(project);
    if (points.every(point => point.x < 0) || points.every(point => point.x > w) ||
      points.every(point => point.y < 0) || points.every(point => point.y > h)) return;
    shapes.push({ depth: vertices.reduce((sum, point) => sum + point.z, 0) / vertices.length, points, color, alpha });
  }
  for (const shrine of state.shrines) {
    if (Math.hypot(shrine.x - view.x, shrine.y - view.y) > viewDistance) continue;
    const base = terrainHeight(state.terrain, shrine.x, shrine.y);
    const point = (x, y, z) => ({ x: shrine.x + x, y: shrine.y + y, z: base + z });
    const corners = [[-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55]];
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      addWorldShape([point(...a, 0.04), point(...b, 0.04), point(...b, 0.38), point(...a, 0.38)],
        i % 2 ? "#ac8db6" : "#c2a4c7");
    }
    addWorldShape(corners.map(corner => point(...corner, 0.38)), "#f6ddea");
    const spin = animationTime / 900 + shrine.id, bob = Math.sin(animationTime / 450 + shrine.id) * 0.08;
    const crystal = Array.from({ length: 4 }, (_, i) => {
      const a = spin + i * Math.PI / 2;
      return point(Math.cos(a) * 0.34, Math.sin(a) * 0.34, 1.1 + bob);
    });
    const top = point(0, 0, 1.65 + bob), bottom = point(0, 0, 0.55 + bob);
    const colors = shrine.complete ? ["#f8db88", "#fff3ba", "#eabf6d", "#ffe29b"] :
      ["#a5e8e4", "#e1fff6", "#81cfcf", "#c2f5ee"];
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      addWorldShape([top, crystal[i], crystal[next]], colors[i]);
      addWorldShape([bottom, crystal[next], crystal[i]], colors[(i + 2) % 4]);
    }
    if (shrine.active) {
      const sx = -sin * 0.36, sy = cos * 0.36;
      addWorldShape([point(-sx, -sy, 0.4), point(sx, sy, 0.4), point(sx * 0.5, sy * 0.5, 5), point(-sx * 0.5, -sy * 0.5, 5)],
        "#e4fff5", 0.25 + 0.08 * Math.sin(animationTime / 180));
      const marker = camera(point(0, 0, 2));
      if (marker.z > 0.15) {
        const p = project(marker), width = Math.max(12, focal / marker.z);
        shapes.push({ depth: marker.z, health: shrine.charge / state.interactionRules.shrineDuration, x: p.x - width / 2,
          y: p.y, width, barColor: "#a5f4dd", label: "SHRINE" });
      }
    }
  }
  const livingPlayers = state.players.filter(player => player.alive);
  const detailDistance = state.enemies.length > 32 ? 3 : { low: 4, medium: 6, high: 10 }[settings.graphics];
  for (const enemy of state.enemies) {
    const distance = Math.hypot(enemy.x - view.x, enemy.y - view.y);
    if (distance > viewDistance + enemy.size) continue;
    const ground = terrainHeight(state.terrain, enemy.x, enemy.y);
    const center = camera({ x: enemy.x, y: enemy.y, z: ground + enemy.size * 0.5 });
    if (center.z < 0.15 - enemy.size * 0.5 ||
      Math.abs(center.x) > Math.max(0, center.z) * w / (2 * focal) + enemy.size) continue;
    if ((enemy.type === "boss" || enemy.type === "miniboss") && enemy.windup > 0) {
      const radius = enemy.type === "boss" ? 3.2 : 1.8;
      const ringPoint = (angle, distance) => {
        const x = Math.max(0, Math.min(state.terrain[0].length - 1.001, enemy.x + Math.cos(angle) * distance));
        const y = Math.max(0, Math.min(state.terrain.length - 1.001, enemy.y + Math.sin(angle) * distance));
        return { x, y, z: terrainHeight(state.terrain, x, y) + 0.04 };
      };
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, b = (i + 1) * Math.PI / 8;
        addWorldShape([ringPoint(a, radius - 0.16), ringPoint(a, radius), ringPoint(b, radius), ringPoint(b, radius - 0.16)],
          "#ff8ba6", 0.7 + 0.2 * Math.sin(animationTime / 100));
      }
    }
    const target = livingPlayers.reduce((closest, player) =>
      Math.hypot(player.x - enemy.x, player.y - enemy.y) < Math.hypot(closest.x - enemy.x, closest.y - enemy.y) ? player : closest, livingPlayers[0] || view);
    const direction = Math.atan2(target.y - enemy.y, target.x - enemy.x);
    const fx = Math.cos(direction), fy = Math.sin(direction), sx = -fy, sy = fx;
    const localCamera = { x: ((view.x - enemy.x) * sx + (view.y - enemy.y) * sy) / enemy.size,
      y: ((view.x - enemy.x) * fx + (view.y - enemy.y) * fy) / enemy.size, z: (eye - ground) / enemy.size };
    const walk = enemy.moving && !enemy.dead ? Math.sin(time / 130 + enemy.id) : 0;
    const death = enemy.dead ? Math.max(0, Math.min(1, 1 - enemy.deathRemaining / 0.8)) : 0;
    const useDetailedModel = distance < detailDistance || enemy.type === "boss";
    const model = enemyModels[enemy.type][useDetailedModel ? "detailed" : "simplified"];
    const shadow = [];
    for (let i = 0; i < 8; i++) {
      const direction = i * Math.PI / 4;
      const x = Math.max(0, Math.min(state.terrain[0].length - 1.001, enemy.x + Math.cos(direction) * enemy.size * 0.32));
      const y = Math.max(0, Math.min(state.terrain.length - 1.001, enemy.y + Math.sin(direction) * enemy.size * 0.24));
      shadow.push(camera({ x, y, z: terrainHeight(state.terrain, x, y) + 0.025 }));
    }
    const clippedShadow = clipNear(shadow);
    if (clippedShadow.length >= 3) shapes.push({
      depth: clippedShadow.reduce((sum, point) => sum + point.z, 0) / clippedShadow.length,
      points: clippedShadow.map(project), color: "rgba(42,65,43,.32)", alpha: 1 - death
    });
    const transformed = model.vertices.map(vertex => {
      const step = vertex.part === "left" ? walk : vertex.part === "right" ? -walk : 0;
      const x = (vertex.x + vertex.z * death * 0.45) * enemy.size;
      const y = (vertex.y + step * 0.07) * enemy.size;
      const z = (vertex.z * (1 - death * 0.65) + Math.max(0, step) * 0.035 +
        (enemy.type === "miniboss" && enemy.awake && !enemy.dead ? Math.abs(Math.sin(animationTime / 220)) * 0.025 : 0)) * enemy.size;
      return camera({ x: enemy.x + sx * x + fx * y, y: enemy.y + sy * x + fy * y, z: ground + z });
    });
    const detailed = distance < { low: 10, medium: 18, high: 28 }[settings.graphics] || enemy.type === "boss";
    for (const face of model.faces) {
      if (face.detail && !detailed) continue;
      const vertex = model.vertices[face.indices[0]], n = face.normal;
      if (n.x * (localCamera.x - vertex.x) + n.y * (localCamera.y - vertex.y) +
        n.z * (localCamera.z - vertex.z) <= 0) continue;
      const vertices = clipNear(face.indices.map(index => transformed[index]));
      if (vertices.length < 3) continue;
      const points = vertices.map(project);
      if (points.every(point => point.x < 0) || points.every(point => point.x > w) ||
        points.every(point => point.y < 0) || points.every(point => point.y > h)) continue;
      shapes.push({ depth: vertices.reduce((sum, point) => sum + point.z, 0) / vertices.length, points,
        color: enemyHits.get(enemy.id)?.until > time ? "#fff2e5" : face.color, alpha: 1 - death * 0.8 });
    }
    if (!enemy.dead && enemy.type !== "boss" && (enemy.health < enemy.maxHealth || enemy.type === "miniboss")) {
      const top = camera({ x: enemy.x, y: enemy.y, z: ground + enemy.size * 1.12 });
      if (top.z > 0.15) {
        const point = project(top), width = Math.max(4, focal * enemy.size * 0.6 / top.z);
        shapes.push({ depth: top.z, health: enemy.health / enemy.maxHealth, x: point.x - width / 2, y: point.y, width,
          label: enemy.type === "miniboss" ? "MEADOW GUARDIAN" : "" });
      }
    }
  }
  for (const sprite of state.players.filter(player => player.id !== id)) {
    const ground = terrainHeight(state.terrain, sprite.x, sprite.y) + (sprite.z || 0);
    const height = 1.5;
    const bottom = camera({ x: sprite.x, y: sprite.y, z: ground + 0.1 });
    const top = camera({ x: sprite.x, y: sprite.y, z: ground + height });
    if (bottom.z <= 0.15 || top.z <= 0.15) continue;
    const a = project(top), b = project(bottom);
    const spriteHeight = b.y - a.y, spriteWidth = spriteHeight * (100 / 140);
    if (spriteHeight <= 0 || a.x + spriteWidth < 0 || a.x - spriteWidth > w) continue;
    shapes.push({ depth: (bottom.z + top.z) / 2, sprite: { ...sprite, kind: "player", fallen: !sprite.alive }, x: (a.x + b.x) / 2 - spriteWidth / 2,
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
      ctx.rotate(sprite.fallen ? -1.1 : walk * 0.06 + death * 1.05);
      ctx.translate(0, -Math.abs(walk) * shape.height * 0.025);
      ctx.scale(1 + Math.abs(walk) * 0.025, 1 - death * 0.35);
      ctx.globalAlpha = 1 - death * 0.8;
      ctx.drawImage(getSprite(sprite), -shape.width / 2, -shape.height, shape.width, shape.height);
      ctx.restore();
      if (sprite.fallen) {
        const rescuer = state.players.find(player => player.reviveTarget === sprite.id);
        if (rescuer) {
          const progress = rescuer.reviveProgress / state.interactionRules.reviveDuration;
          ctx.fillStyle = `rgba(255,235,166,${0.2 + progress * 0.35})`; ctx.beginPath();
          ctx.arc(shape.x + shape.width / 2, shape.y + shape.height * 0.65,
            Math.max(4, shape.width * (0.25 + progress * 0.25)), 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#ffe4a6"; ctx.textAlign = "center"; ctx.font = "bold 11px sans-serif";
        ctx.fillText("✚ REVIVE", shape.x + shape.width / 2, shape.y - 5 + Math.sin(animationTime / 350) * 3);
      }
    } else if (shape.health !== undefined) {
      ctx.fillStyle = "rgba(36,20,45,.8)"; ctx.fillRect(shape.x, shape.y - 7, shape.width, 4);
      ctx.fillStyle = shape.barColor || "#ffb5d1"; ctx.fillRect(shape.x, shape.y - 7, shape.width * Math.max(0, shape.health), 4);
      if (shape.label) {
        ctx.fillStyle = "#fff4d2"; ctx.textAlign = "center"; ctx.font = "bold 9px sans-serif";
        ctx.fillText(shape.label, shape.x + shape.width / 2, shape.y - 11);
      }
    }
    else {
      ctx.globalAlpha = shape.alpha ?? 1;
      ctx.fillStyle = shape.color; ctx.beginPath();
      ctx.moveTo(shape.points[0].x, shape.points[0].y);
      for (const point of shape.points.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.closePath(); ctx.fill();
      if (shape.terrain) { ctx.strokeStyle = shape.color; ctx.lineWidth = 0.6; ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
  }
  if (joined && state.phase !== "lobby") drawWeapon(w, h, time);
  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.12, w / 2, h / 2, w * 0.7);
  vignette.addColorStop(0, "rgba(0,0,0,0)"); vignette.addColorStop(1, "rgba(37,18,53,.28)");
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
}

function getSprite(sprite) {
  const key = sprite.kind;
  if (spriteCache[key]) return spriteCache[key];
  const spriteCanvas = document.createElement("canvas");
  spriteCanvas.width = 100; spriteCanvas.height = 140;
  const s = spriteCanvas.getContext("2d");
  s.fillStyle = "#f2b1d0"; s.beginPath(); s.ellipse(50, 80, 34, 36, 0, 0, Math.PI * 2); s.fill();
  s.beginPath(); s.arc(53, 37, 22, 0, Math.PI * 2); s.fill();
  s.beginPath(); s.moveTo(36, 25); s.lineTo(38, 4); s.lineTo(50, 20); s.moveTo(57, 20); s.lineTo(70, 5); s.lineTo(70, 30); s.fill();
  s.fillStyle = "#b98cda"; s.fillRect(19, 62, 12, 54); s.fillRect(25, 106, 13, 30); s.fillRect(61, 106, 13, 30);
  s.fillStyle = "#463253"; s.fillRect(54, 35, 5, 7);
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
  const scale = mapCanvas.width / state.map.length;
  const left = 0, top = 0;
  mapCtx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  for (let y = 0; y < state.map.length; y++)
    for (let x = 0; x < state.map[y].length; x++) {
    const height = state.terrain[y][x];
    const shade = Math.max(25, Math.min(115, Math.round(45 + height * 15)));
    mapCtx.fillStyle = state.map[y][x] ? "#25392b" : `rgb(${shade},${shade + 20},${shade - 5})`;
    mapCtx.fillRect((x - left) * scale, (y - top) * scale, scale, scale);
  }
  for (const enemy of state.enemies) {
    if (enemy.dead) continue;
    mapCtx.fillStyle = enemy.type === "boss" || enemy.type === "miniboss" ? "#ffd78f" : "#ff9bb5";
    const size = enemy.type === "boss" || enemy.type === "miniboss" ? 6 : 3;
    mapCtx.fillRect((enemy.x - left) * scale - 2, (enemy.y - top) * scale - 2, size, size);
  }
  for (const shrine of state.shrines.filter(entry => !entry.complete)) {
    mapCtx.fillStyle = "#ffdf89"; mapCtx.beginPath();
    mapCtx.arc((shrine.x - left) * scale, (shrine.y - top) * scale, 4, 0, Math.PI * 2); mapCtx.fill();
  }
  for (const player of state.players) {
    mapCtx.fillStyle = !player.alive ? "#ff8c9f" : player.id === id ? "#d8efa6" : "#8ccfc0";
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
    if (me && joined && !$("#team").classList.contains("hidden")) drawMap(me);
  }
  if (time > noticeUntil) $("#notice").textContent = "";
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
