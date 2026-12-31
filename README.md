# Hollow Signal

A small, browser-based first-person cooperative roguelike. Explore a randomized labyrinth, defeat waves of enemies, and pick up relics that stack movement speed, attack speed, maximum health, or damage. Blood Tonics restore health. All players on the same server share the dungeon and its loot.

## Run locally

Requires Node.js 18 or newer.

```sh
npm install
npm start
```

Open `http://localhost:3000`. To play together on a local network, other players should open `http://<host-lan-ip>:3000`; allow the port through the host's firewall if needed. Set `PORT` to change the listening port. Only host this server on a network you trust; it has no authentication or encryption.

## Deploy with GitHub Pages

GitHub Pages hosts only the frontend. Multiplayer requires a separately hosted, continuously running Node.js server; the game cannot run on GitHub Pages alone.

1. Deploy this project to a Node.js host that supports long-lived WebSocket connections. Use Node.js 18 or newer, `npm install` to install dependencies, and `npm start` to start it. The server listens on the host's `PORT` environment variable, or port 3000 by default. Configure the host or a reverse proxy to expose it over TLS and forward WebSocket upgrades. Its public address must be a `wss://` URL, such as `wss://game.example.com`.
2. Push this project to GitHub. Under **Settings → Secrets and variables → Actions → Variables**, create a repository variable named `GAME_SERVER_URL` containing that public WebSocket URL. This URL is public configuration, not a secret.
3. Under **Settings → Pages**, select **GitHub Actions** as the build and deployment source. The included workflow deploys the `public` directory when the default branch is pushed; it can also be started manually from the Actions tab. If you change the variable, rerun the workflow to publish the new configuration.
4. Open the Pages URL once deployment completes. The join button becomes available when the game connects to the server. If no server URL is configured, or the server is unreachable, the page displays an error.

All players must connect to the same server instance to share a dungeon. The world is stored in memory and resets when the server restarts or everyone disconnects. The server is a prototype without authentication, access controls, or abuse protection; TLS protects transport but does not make it suitable for an untrusted public deployment without additional safeguards.

For static hosting outside the provided workflow, set `window.HOLLOW_SIGNAL_SERVER_URL` in `public/config.js` to the server's WebSocket URL before publishing. The default empty value connects to the same host serving the page, preserving local play. HTTPS pages require `wss://`, not `ws://`.

## Controls

Enter a callsign and click **Enter the Hollow**. Click the game to capture the mouse. Use **WASD** to move, the **mouse** to look, and hold **left click** to fire. Hold **Tab** to see your team and press **Esc** to release the mouse. Touch controls are not supported. Walk over relics to collect them. A new wave arrives five seconds after the last enemy falls. On death, descend again to rejoin with base stats. When everyone disconnects, the dungeon resets.

Run the game logic tests with `npm test`.
