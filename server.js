const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { WebSocketServer, WebSocket } = require("ws");
const { createGame, addPlayer, setInput, tick, snapshot } = require("./game");

const port = Number(process.env.PORT) || 3000;
const publicDir = path.join(__dirname, "public");
const files = { "/": ["index.html", "text/html; charset=utf-8"], "/style.css": ["style.css", "text/css; charset=utf-8"], "/config.js": ["config.js", "text/javascript; charset=utf-8"], "/client.js": ["client.js", "text/javascript; charset=utf-8"] };
const server = http.createServer((req, res) => {
  const file = files[new URL(req.url, "http://localhost").pathname];
  if (!file) { res.writeHead(404); res.end("Not found"); return; }
  fs.readFile(path.join(publicDir, file[0]), (error, data) => {
    if (error) { console.error(error); res.writeHead(500); res.end("Server error"); return; }
    res.writeHead(200, { "Content-Type": file[1], "Cache-Control": "no-store" }); res.end(data);
  });
});
const wss = new WebSocketServer({ server, maxPayload: 2048 });
let game = createGame();
let nextPlayerId = 1;
wss.on("connection", socket => {
  let player = null;
  socket.on("error", error => console.error("Socket error:", error.message));
  socket.on("message", data => {
    let message;
    try { message = JSON.parse(data.toString()); } catch { socket.close(1003, "Invalid JSON"); return; }
    if (!message || typeof message !== "object") return;
    if (message.type === "join" && !player) {
      player = addPlayer(game, String(nextPlayerId++), typeof message.name === "string" ? message.name : "");
      socket.send(JSON.stringify({ type: "welcome", id: player.id }));
    } else if (message.type === "input" && player && player.alive) setInput(player, message);
    else if (message.type === "restart" && player && !player.alive) {
      const name = player.name, id = player.id;
      player = addPlayer(game, id, name);
    }
  });
  socket.on("close", () => {
    if (player) delete game.players[player.id];
    if (!Object.keys(game.players).length) game = createGame();
  });
});
setInterval(() => {
  tick(game, 1 / 30);
  const state = JSON.stringify({ type: "state", ...snapshot(game) });
  for (const socket of wss.clients) if (socket.readyState === WebSocket.OPEN) socket.send(state);
}, 1000 / 30);
server.listen(port, "0.0.0.0", () => console.log(`Hollow Signal listening on http://localhost:${port}`));
