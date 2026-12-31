const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { WebSocket } = require("ws");

test("an empty GAME_HOST fails rather than listening on all interfaces", async () => {
  const server = spawn(process.execPath, ["server.js"], {
    cwd: require("node:path").join(__dirname, ".."),
    env: { ...process.env, PORT: "0", GAME_HOST: " " },
    stdio: ["ignore", "ignore", "pipe"]
  });
  let errors = "";
  server.stderr.on("data", data => { errors += data.toString(); });
  const [code] = await once(server, "close");
  assert.notEqual(code, 0);
  assert.match(errors, /GAME_HOST must not be empty/);
});

test("lobby codes isolate games, support joining, and expire when empty", async t => {
  const server = spawn(process.execPath, ["server.js"], {
    cwd: require("node:path").join(__dirname, ".."),
    env: { ...process.env, PORT: "0", GAME_HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
  });

  const [output] = await once(server.stdout, "data");
  assert.match(output.toString(), /listening on 127\.0\.0\.1:/);
  const port = Number(output.toString().match(/127\.0\.0\.1:(\d+)/)?.[1]);
  assert.ok(port, `Server failed to report its port: ${output}`);
  const response = await fetch(`http://localhost:${port}/`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /lobby-code/);
  assert.equal((await fetch(`http://localhost:${port}/items.js`)).status, 200);
  const enemyModels = await fetch(`http://localhost:${port}/enemy-models.js`);
  assert.equal(enemyModels.status, 200);
  assert.match(enemyModels.headers.get("content-type"), /text\/javascript/);
  const music = await fetch(`http://localhost:${port}/music.mp3`);
  assert.equal(music.status, 200);
  assert.equal(music.headers.get("content-type"), "audio/mpeg");
  const musicBytes = await require("node:fs/promises").readFile(require("node:path").join(__dirname, "..", "public", "music.mp3"));
  assert.deepEqual(Buffer.from(await music.arrayBuffer()), musicBytes);
  const partial = await fetch(`http://localhost:${port}/music.mp3`, { headers: { Range: "bytes=100-199" } });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get("content-range"), `bytes 100-199/${musicBytes.length}`);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), musicBytes.subarray(100, 200));
  const suffix = await fetch(`http://localhost:${port}/music.mp3`, { headers: { Range: "bytes=-10" } });
  assert.equal(suffix.status, 206);
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), musicBytes.subarray(-10));
  const invalidRange = await fetch(`http://localhost:${port}/music.mp3`, { headers: { Range: `bytes=${musicBytes.length}-` } });
  assert.equal(invalidRange.status, 416);
  assert.equal(invalidRange.headers.get("content-range"), `bytes */${musicBytes.length}`);

  async function connect() {
    const socket = new WebSocket(`ws://localhost:${port}`);
    sockets.push(socket);
    const messages = [];
    socket.on("message", data => messages.push(JSON.parse(data.toString())));
    await once(socket, "open");
    return {
      socket, messages,
      send: message => socket.send(JSON.stringify(message)),
      async next(type, predicate = () => true) {
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline) {
          const index = messages.findIndex(message => message.type === type && predicate(message));
          if (index !== -1) return messages.splice(index, 1)[0];
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.fail(`Timed out waiting for ${type}`);
      }
    };
  }

  const host = await connect();
  const guest = await connect();
  const other = await connect();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(host.messages.length, 0, "unjoined clients must not receive game state");

  host.send({ type: "join", mode: "create", name: "Host", code: "" });
  const hostWelcome = await host.next("welcome");
  assert.match(hostWelcome.code, /^[A-Z2-9]{6}$/);
  assert.equal(hostWelcome.terrain.length, hostWelcome.map.length + 1);

  guest.send({ type: "join", name: "Guest", code: "bad!" });
  assert.match((await guest.next("joinError")).message, /6 letters or numbers/);
  guest.send({ type: "join", name: "Guest", code: ` ${hostWelcome.code.toLowerCase()} ` });
  const guestWelcome = await guest.next("welcome");
  assert.equal(guestWelcome.code, hostWelcome.code);
  assert.deepEqual(guestWelcome.terrain, hostWelcome.terrain);
  other.send({ type: "join", name: "Other", code: "" });
  const otherWelcome = await other.next("welcome");
  assert.notEqual(otherWelcome.code, hostWelcome.code);

  const sharedState = await guest.next("state", state => state.players.length === 2);
  assert.deepEqual(sharedState.players.map(player => player.name).sort(), ["Guest", "Host"]);
  assert.equal(sharedState.phase, "lobby");
  assert.equal(sharedState.hostId, hostWelcome.id);
  assert.equal(sharedState.terrain, undefined);
  assert.ok(Array.isArray(sharedState.shrines));
  assert.ok(["reviveDuration", "reviveRadius", "shrineDuration", "shrineRadius"]
    .every(key => Number.isFinite(sharedState.interactionRules[key]) && sharedState.interactionRules[key] > 0));
  const isolatedState = await other.next("state");
  assert.deepEqual(isolatedState.players.map(player => player.name), ["Other"]);

  const third = await connect(), fourth = await connect(), fifth = await connect();
  third.send({ type: "join", name: "Third", code: hostWelcome.code });
  fourth.send({ type: "join", name: "Fourth", code: hostWelcome.code });
  await third.next("welcome"); await fourth.next("welcome");
  fifth.send({ type: "join", name: "Fifth", code: hostWelcome.code });
  assert.match((await fifth.next("joinError")).message, /full/i);
  fifth.send({ type: "join", name: "Fifth", code: otherWelcome.code });
  assert.equal((await fifth.next("welcome")).code, otherWelcome.code);
  third.socket.close(); fourth.socket.close();
  await Promise.all([once(third.socket, "close"), once(fourth.socket, "close")]);
  await host.next("state", state => state.phase === "lobby" && state.players.length === 2);
  fifth.socket.close();
  await once(fifth.socket, "close");

  guest.send({ type: "start" });
  assert.match((await guest.next("lobbyError")).message, /host/i);
  host.send({ type: "ready", ready: true });
  host.send({ type: "start" });
  assert.match((await host.next("lobbyError")).message, /ready/i);
  guest.send({ type: "ready", ready: true });
  await host.next("state", state => state.players.length === 2 && state.players.every(player => player.ready));
  host.send({ type: "start" });
  const opening = await guest.next("state", state => state.phase === "case" && state.caseKind === "initial");
  assert.equal(opening.elapsed, 0);
  assert.equal(opening.completedCases, 0);
  const late = await connect();
  late.send({ type: "join", mode: "join", name: "Late", code: hostWelcome.code });
  assert.match((await late.next("joinError")).message, /started/i);
  host.send({ type: "collect" }); guest.send({ type: "collect" });
  await guest.next("state", state => state.phase === "playing");
  host.send({ type: "input", jump: true, pitch: 0.3 });
  const jumpingState = await guest.next("state", state => state.phase === "playing" && state.players.some(player => player.name === "Host" && player.z > 0));
  assert.equal(jumpingState.players.find(player => player.name === "Host").pitch, 0.3);

  host.socket.close();
  await once(host.socket, "close");
  const remainingState = await guest.next("state", state => state.players.length === 1 && state.phase === "playing");
  assert.equal(remainingState.players[0].name, "Guest");
  assert.equal(remainingState.hostId, guestWelcome.id);
  guest.socket.close();
  await once(guest.socket, "close");

  const retry = await connect();
  retry.send({ type: "join", name: "Retry", code: hostWelcome.code });
  assert.match((await retry.next("joinError")).message, /not found/i);
  retry.send({ type: "join", name: "Retry", code: otherWelcome.code });
  assert.equal((await retry.next("welcome")).code, otherWelcome.code);
  const otherState = await other.next("state", state => state.players.length === 2);
  assert.deepEqual(otherState.players.map(player => player.name).sort(), ["Other", "Retry"]);
  other.socket.close();
  await once(other.socket, "close");
  const transferred = await retry.next("state", state => state.phase === "lobby" && state.players.length === 1 && state.hostId === state.players[0].id);
  assert.equal(transferred.players[0].name, "Retry");
  retry.send({ type: "ready", ready: true });
  retry.send({ type: "start" });
  await retry.next("state", state => state.phase === "case" && state.caseKind === "initial");

  const solo = await connect();
  solo.send({ type: "join", mode: "solo", name: "Solo", code: "" });
  const soloWelcome = await solo.next("welcome");
  assert.equal(soloWelcome.solo, true);
  const soloState = await solo.next("state", state => state.phase === "case");
  assert.equal(soloState.caseKind, "initial");
  assert.equal(soloState.elapsed, 0);
  const soloGuest = await connect();
  soloGuest.send({ type: "join", mode: "join", name: "Guest", code: soloWelcome.code });
  assert.match((await soloGuest.next("joinError")).message, /started/i);
});

test("multiplayer inputs synchronize revives and shrine rewards", async t => {
  const script = `
    const game = require("./game");
    const tick = game.tick;
    game.tick = (state, dt) => {
      state.enemies = [];
      const players = Object.values(state.players);
      if (state.phase === "playing" && players.length === 2 && !state.testSetup) {
        state.testSetup = true;
        const shrine = state.shrines[0];
        players[0].x = shrine.x; players[0].y = shrine.y;
        players[1].x = shrine.x + 0.5; players[1].y = shrine.y;
        players[1].alive = false; players[1].health = 0;
      }
      tick(state, dt * 10);
    };
    require("./server");
  `;
  const server = spawn(process.execPath, ["-e", script], {
    cwd: require("node:path").join(__dirname, ".."),
    env: { ...process.env, PORT: "0", GAME_HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit"); server.kill(); await exited;
    }
  });
  const [output] = await once(server.stdout, "data");
  const port = Number(output.toString().match(/127\.0\.0\.1:(\d+)/)?.[1]);
  assert.ok(port);
  async function connect() {
    const socket = new WebSocket(`ws://localhost:${port}`), messages = [];
    sockets.push(socket);
    socket.on("message", data => messages.push(JSON.parse(data.toString())));
    await once(socket, "open");
    return {
      send: message => socket.send(JSON.stringify(message)),
      async next(type, predicate = () => true) {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const index = messages.findIndex(message => message.type === type && predicate(message));
          if (index >= 0) return messages.splice(index, 1)[0];
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        assert.fail(`Timed out waiting for ${type}`);
      }
    };
  }
  const host = await connect(), guest = await connect();
  host.send({ type: "join", mode: "create", name: "Host", code: "" });
  const welcome = await host.next("welcome");
  guest.send({ type: "join", mode: "join", name: "Guest", code: welcome.code });
  const guestWelcome = await guest.next("welcome");
  host.send({ type: "ready", ready: true }); guest.send({ type: "ready", ready: true });
  await host.next("state", state => state.phase === "lobby" && state.players.length === 2 && state.players.every(player => player.ready));
  host.send({ type: "start" });
  await host.next("state", state => state.phase === "case");
  host.send({ type: "collect" }); guest.send({ type: "collect" });
  const downed = await guest.next("state", state => state.phase === "playing" && state.players.some(player => player.id === guestWelcome.id && !player.alive));
  assert.equal(downed.shrines[0].active, true);
  host.send({ type: "input", interact: true });
  const reviving = await guest.next("state", state => state.players.some(player => player.id === welcome.id && player.reviveProgress > 0));
  assert.equal(reviving.players.find(player => player.id === welcome.id).reviveTarget, guestWelcome.id);
  const revived = await guest.next("state", state => state.players.some(player => player.id === guestWelcome.id && player.reviveSeq === 1));
  assert.equal(revived.players.find(player => player.id === guestWelcome.id).alive, true);
  const charged = await host.next("state", state => state.shrines[0].complete);
  assert.ok(charged.players.every(player => player.inventory.boots));
});

test("accelerated multiplayer run pauses for cases, reaches the boss, and restarts", async t => {
  const script = `
    const game = require("./game");
    const create = game.createGame, tick = game.tick;
    game.createGame = (...args) => {
      const state = create(...args);
      state.terrain.forEach(row => row.fill(0));
      return state;
    };
    game.tick = (state, dt) => {
      const players = Object.values(state.players);
      for (const player of players) player.health = 1000000;
      state.enemies = state.enemies.filter(enemy => enemy.type === "boss");
      for (const boss of state.enemies) {
        boss.x = players[0].x + 1; boss.y = players[0].y; boss.health = 1;
      }
      tick(state, dt * 600);
    };
    require("./server");
  `;
  const server = spawn(process.execPath, ["-e", script], {
    cwd: require("node:path").join(__dirname, ".."),
    env: { ...process.env, PORT: "0", GAME_HOST: "0.0.0.0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit"); server.kill(); await exited;
    }
  });
  const [output] = await once(server.stdout, "data");
  const port = Number(output.toString().match(/0\.0\.0\.0:(\d+)/)?.[1]);
  assert.ok(port);

  async function connect() {
    const socket = new WebSocket(`ws://localhost:${port}`), messages = [];
    sockets.push(socket);
    socket.on("message", data => messages.push(JSON.parse(data.toString())));
    await once(socket, "open");
    return {
      messages, send: message => socket.send(JSON.stringify(message)),
      async next(type, predicate = () => true) {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const index = messages.findIndex(message => message.type === type && predicate(message));
          if (index >= 0) return messages.splice(index, 1)[0];
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        assert.fail(`Timed out waiting for ${type}`);
      }
    };
  }
  const host = await connect(), guest = await connect();
  host.send({ type: "join", name: "Host", code: "" });
  const welcome = await host.next("welcome");
  guest.send({ type: "join", name: "Guest", code: welcome.code });
  await guest.next("welcome");
  host.send({ type: "ready", ready: true });
  guest.send({ type: "ready", ready: true });
  await host.next("state", state => state.phase === "lobby" && state.players.length === 2 && state.players.every(player => player.ready));
  host.send({ type: "start" });
  const opening = await host.next("state", state => state.phase === "case" && state.caseKind === "initial");
  assert.equal(opening.elapsed, 0);
  host.send({ type: "collect" }); guest.send({ type: "collect" });
  for (let completed = 0; completed < 5; completed++) {
    const paused = await host.next("state", state => state.phase === "case" && state.caseKind === "timed" && state.completedCases === completed);
    assert.equal(paused.elapsed, (completed + 1) * 180);
    host.send({ type: "collect" });
    const waiting = await guest.next("state", state => state.phase === "case" &&
      state.caseKind === "timed" && state.completedCases === completed && state.players.some(player => player.name === "Host" && !player.pendingReward));
    assert.ok(waiting.players.find(player => player.name === "Guest").pendingReward);
    guest.send({ type: "collect" });
  }
  await host.next("state", state => state.phase === "boss" && state.enemies.some(enemy => enemy.type === "boss"));
  host.send({ type: "input", angle: 0, pitch: 0, shoot: true });
  await guest.next("state", state => state.phase === "won");
  guest.send({ type: "restart" });
  assert.match((await guest.next("lobbyError")).message, /host/i);
  host.send({ type: "restart" });
  const world = await host.next("newRun");
  assert.equal(world.map.length, 49);
  host.messages.length = 0;
  const restarted = await host.next("state", state => state.phase === "lobby" && state.completedCases === 0 && state.players.length === 2);
  assert.equal(restarted.players.length, 2);
  assert.ok(restarted.players.every(player => player.alive && !player.ready && !Object.keys(player.inventory).length));
  const newGuest = await connect();
  newGuest.send({ type: "join", mode: "join", name: "New", code: welcome.code });
  await newGuest.next("welcome");
  await host.next("state", state => state.phase === "lobby" && state.players.length === 3);

  const solo = await connect();
  solo.send({ type: "join", mode: "solo", name: "Solo", code: "" });
  await solo.next("welcome");
  await solo.next("state", state => state.phase === "case" && state.caseKind === "initial");
  solo.send({ type: "collect" });
  for (let completed = 0; completed < 5; completed++) {
    await solo.next("state", state => state.phase === "case" && state.caseKind === "timed" && state.completedCases === completed);
    solo.send({ type: "collect" });
  }
  await solo.next("state", state => state.phase === "boss");
  solo.send({ type: "input", angle: 0, pitch: 0, shoot: true });
  await solo.next("state", state => state.phase === "won");
  solo.send({ type: "restart" });
  await solo.next("newRun");
  solo.messages.length = 0;
  const soloRestart = await solo.next("state", state => state.phase === "case" && state.caseKind === "initial");
  assert.equal(soloRestart.elapsed, 0);
  assert.equal(soloRestart.completedCases, 0);
  assert.ok(soloRestart.players[0].pendingReward);
});
