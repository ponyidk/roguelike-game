const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomInt } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { WebSocketServer, WebSocket } = require("ws");
const { createGame, addPlayer, removePlayer, setReady, startRun, collectReward, setInput, tick, snapshot } = require("./game");

const port = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
const host = process.env.GAME_HOST === undefined ? "0.0.0.0" : process.env.GAME_HOST.trim();
if (!host) throw new Error("GAME_HOST must not be empty.");
const publicDir = path.join(__dirname, "public");
const files = { "/": ["index.html", "text/html; charset=utf-8"], "/style.css": ["style.css", "text/css; charset=utf-8"], "/config.js": ["config.js", "text/javascript; charset=utf-8"], "/terrain.js": ["terrain.js", "text/javascript; charset=utf-8"], "/items.js": ["items.js", "text/javascript; charset=utf-8"], "/enemy-models.js": ["enemy-models.js", "text/javascript; charset=utf-8"], "/client.js": ["client.js", "text/javascript; charset=utf-8"], "/music.mp3": ["music.mp3", "audio/mpeg"] };

function serveMusic(req, res, filename) {
  fs.stat(filename, (error, stats) => {
    if (error) { console.error(error); res.writeHead(500); res.end("Server error"); return; }
    const size = stats.size;
    let start = 0, end = size - 1;
    const range = req.headers.range;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Accept-Ranges", "bytes");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match && (match[1] || match[2])) {
        if (!match[1]) {
          const suffix = Number(match[2]);
          if (Number.isSafeInteger(suffix) && suffix > 0) start = Math.max(0, size - suffix);
          else start = size;
        } else {
          start = Number(match[1]);
          if (match[2]) end = Math.min(Number(match[2]), end);
        }
      } else start = size;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
        res.writeHead(416, { "Content-Range": `bytes */${size}` }); res.end(); return;
      }
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    res.writeHead(range ? 206 : 200, { "Content-Length": size ? end - start + 1 : 0 });
    if (req.method === "HEAD" || !size) { res.end(); return; }
    const stream = fs.createReadStream(filename, { start, end });
    stream.on("error", streamError => { console.error(streamError); res.destroy(streamError); });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const file = files[new URL(req.url, "http://localhost").pathname];
  if (!file) { res.writeHead(404); res.end("Not found"); return; }
  if (file[0] === "music.mp3") { serveMusic(req, res, path.join(publicDir, file[0])); return; }
  fs.readFile(path.join(publicDir, file[0]), (error, data) => {
    if (error) { console.error(error); res.writeHead(500); res.end("Server error"); return; }
    res.writeHead(200, { "Content-Type": file[1], "Cache-Control": "no-store" }); res.end(data);
  });
});
const wss = new WebSocketServer({ server, maxPayload: 2048 });
const lobbies = new Map();
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let nextPlayerId = 1;

function createLobby(solo = false) {
  let code;
  do {
    code = Array.from({ length: 6 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join("");
  } while (lobbies.has(code));
  const lobby = { code, game: createGame(), sockets: new Set(), solo };
  lobbies.set(code, lobby);
  return lobby;
}

wss.on("connection", socket => {
  let playerId = null, lobby = null;
  socket.on("error", error => console.error("Socket error:", error.message));
  socket.on("message", data => {
    let message;
    try { message = JSON.parse(data.toString()); } catch { socket.close(1003, "Invalid JSON"); return; }
    if (!message || typeof message !== "object") return;
    if (message.type === "join" && !playerId) {
      if (typeof message.code !== "string") {
        socket.send(JSON.stringify({ type: "joinError", message: "Enter a lobby code or leave it blank to create a lobby." }));
        return;
      }
      const code = message.code.trim().toUpperCase();
      const mode = message.mode === undefined ? (code ? "join" : "create") : message.mode;
      if (!["solo", "create", "join"].includes(mode)) {
        socket.send(JSON.stringify({ type: "joinError", message: "Choose solo, create a lobby, or join a lobby." }));
        return;
      }
      if (mode === "join" && !/^[A-Z0-9]{6}$/.test(code)) {
        socket.send(JSON.stringify({ type: "joinError", message: "Lobby codes must be 6 letters or numbers." }));
        return;
      }
      lobby = mode === "join" ? lobbies.get(code) : createLobby(mode === "solo");
      if (!lobby) {
        socket.send(JSON.stringify({ type: "joinError", message: "Lobby not found. Check the code and try again." }));
        return;
      }
      if (mode === "join" && (lobby.solo || lobby.game.phase !== "lobby")) {
        socket.send(JSON.stringify({ type: "joinError", message: "This run has already started and cannot be joined." }));
        lobby = null;
        return;
      }
      if (lobby.sockets.size >= 4) {
        socket.send(JSON.stringify({ type: "joinError", message: "This lobby is full (maximum 4 players)." }));
        lobby = null;
        return;
      }
      const player = addPlayer(lobby.game, String(nextPlayerId++), typeof message.name === "string" ? message.name : "");
      playerId = player.id;
      lobby.sockets.add(socket);
      if (lobby.solo) { setReady(lobby.game, playerId, true); startRun(lobby.game, playerId); }
      socket.send(JSON.stringify({ type: "welcome", id: player.id, code: lobby.code, solo: lobby.solo, map: lobby.game.map, terrain: lobby.game.terrain }));
    } else if (playerId) {
      const player = lobby.game.players[playerId];
      if (message.type === "input" && player.alive && (lobby.game.phase === "playing" || lobby.game.phase === "boss")) setInput(player, message);
      else if (message.type === "collect") collectReward(lobby.game, player);
      else if (message.type === "ready") {
        if (!setReady(lobby.game, playerId, message.ready)) socket.send(JSON.stringify({ type: "lobbyError", message: "Ready status cannot be changed now." }));
      } else if (message.type === "start") {
        if (!startRun(lobby.game, playerId)) socket.send(JSON.stringify({ type: "lobbyError", message: "Only the host can start, and every player must be ready." }));
      }
      else if (message.type === "restart" && (lobby.game.phase === "won" || lobby.game.phase === "lost")) {
        if (lobby.game.hostId !== playerId) {
          socket.send(JSON.stringify({ type: "lobbyError", message: "Only the host can start another run." }));
          return;
        }
        const players = Object.values(lobby.game.players).map(({ id, name }) => ({ id, name }));
        const hostId = lobby.game.hostId;
        lobby.game = createGame();
        for (const existing of players) addPlayer(lobby.game, existing.id, existing.name);
        lobby.game.hostId = hostId;
        if (lobby.solo) { setReady(lobby.game, hostId, true); startRun(lobby.game, hostId); }
        const world = JSON.stringify({ type: "newRun", map: lobby.game.map, terrain: lobby.game.terrain });
        for (const client of lobby.sockets) if (client.readyState === WebSocket.OPEN) client.send(world);
      }
    }
  });
  socket.on("close", () => {
    if (!playerId) return;
    removePlayer(lobby.game, playerId);
    lobby.sockets.delete(socket);
    if (!lobby.sockets.size) lobbies.delete(lobby.code);
  });
});
let lastTick = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  for (const lobby of lobbies.values()) {
    tick(lobby.game, dt);
    const state = JSON.stringify({ type: "state", ...snapshot(lobby.game) });
    for (const socket of lobby.sockets) if (socket.readyState === WebSocket.OPEN) socket.send(state);
  }
}, 1000 / 30);
server.listen(port, host, () => {
  const address = server.address();
  console.log(`Pony Panic listening on ${address.address}:${address.port}`);
});
