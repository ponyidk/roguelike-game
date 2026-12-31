# Pony Panic

A browser-based first-person co-op survival game for one to four players. Explore a low-poly meadow, fight increasingly dangerous enemies, and open magical cases before facing a giant cookie boss.

## Run the server on your PC

Install Node.js 18 or newer. In PowerShell opened in the project directory, run:

```sh
npm.cmd ci
npm.cmd start
```

Keep the terminal open while playing; press Ctrl+C to stop the server. On this PC, open `http://localhost:3000`. For others on the same network, run `ipconfig` in Windows and share `http://<your-IPv4-address>:3000`; allow inbound TCP port 3000 through the host's firewall if needed. The server listens on all network interfaces. To use another port in PowerShell, run `$env:PORT=3001; npm.cmd start` and use that port in the address.

After updating the game, stop the old server with Ctrl+C and start it again from the updated project. Players should refresh the page after the new frontend is deployed. An older server cannot run the current shrine and revive systems.

Enter a pony name and choose **Play Solo**, **Create Lobby**, or enter a code and choose **Join**. In a multiplayer lobby, the host can copy or manually select the six-character code to share. Everyone marks ready and the host starts the run. Codes are case-insensitive; a lobby holds at most four players and locks when the run starts. If the host leaves, another player becomes host. Separate lobbies have separate runs, and a lobby disappears when its last player disconnects or the server stops.

For players outside your local network, a lobby code alone cannot locate or expose your PC: they also need a reachable server address. This may require router port forwarding and firewall configuration, or a separately configured secure tunnel/reverse proxy. Do not expose this prototype directly to the internet: it has no authentication, encryption, or abuse protection. Lobby codes are not passwords or access controls.

## GitHub Pages with a private Tailscale server

GitHub Pages hosts the public game page; both solo and multiplayer still need your PC running the game server. Tailscale Serve provides the private `wss://` connection from the page to that server.

1. Connect your PC and your approved players to Tailscale. Share only your game PC with each player and review your [Tailscale access controls](https://login.tailscale.com/admin/acls). Allow approved players to reach this PC on **TCP 443** (the Tailscale Serve port), not port 3000. Access rules are additive: an existing broad allow rule can grant more access than a new narrow rule. Restrict other services and review Windows Firewall rules too. The game has no player authentication; anyone allowed to reach the endpoint can use it.
2. In PowerShell in the project directory, install dependencies once with `npm.cmd ci`. Then start the server bound only to your PC's IPv4 loopback:

   ```powershell
   $env:GAME_HOST = "127.0.0.1"
   npm.cmd start
   ```

   Keep this terminal open while playing. `GAME_HOST` applies only to this PowerShell session; set it again each time you open a new one. The normal server default remains `0.0.0.0` for LAN play.
3. In a **second** PowerShell window, check for existing Tailscale Serve and Funnel configurations before changing them:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve status
   & "C:\Program Files\Tailscale\tailscale.exe" funnel status
   ```

   Do not overwrite an existing service on HTTPS port 443. If the port is free, start private Serve:

   ```powershell
   & "C:\Program Files\Tailscale\tailscale.exe" serve --bg --https=443 3000
   & "C:\Program Files\Tailscale\tailscale.exe" serve status
   ```

   Follow Tailscale's prompts if HTTPS certificates need enabling. Use **Serve**, not Funnel: Funnel exposes a service to the public internet. The `--bg` configuration persists across restarts; the Node server must still be started separately. See [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) for configuration and removal.
4. The Serve status shows an address like `https://your-pc.your-network.ts.net`. In GitHub, open **Settings → Secrets and variables → Actions → Variables** and set the repository variable `GAME_SERVER_URL` to that exact address with `https://` replaced by `wss://`, for example `wss://your-pc.your-network.ts.net`. This URL is public configuration, not a password; Tailscale policies must enforce access.
5. Push your changes, select **GitHub Actions** under **Settings → Pages**, and run **Actions → Deploy GitHub Pages → Run workflow** on the default branch. Rerun it whenever the variable changes. Players must connect to Tailscale and accept their share before opening the GitHub Pages link. If the page says the meadow is offline, check the server, Serve status, DNS, approved access, and TCP 443 policy.

## Other GitHub Pages hosting

GitHub Pages hosts only the frontend. Multiplayer requires a separately hosted, continuously running Node.js server; the game cannot run on GitHub Pages alone.

1. Deploy this project to a Node.js host that supports long-lived WebSocket connections. Use Node.js 18 or newer, `npm install` to install dependencies, and `npm start` to start it. The server listens on the host's `PORT` environment variable, or port 3000 by default. Configure the host or a reverse proxy to expose it over TLS and forward WebSocket upgrades. Its public address must be a `wss://` URL, such as `wss://game.example.com`.
2. Push this project to GitHub. Under **Settings → Secrets and variables → Actions → Variables**, create a repository variable named `GAME_SERVER_URL` containing that public WebSocket URL. This URL is public configuration, not a secret.
3. Under **Settings → Pages**, select **GitHub Actions** as the build and deployment source. The included workflow deploys the `public` directory when the default branch is pushed; it can also be started manually from the Actions tab. If you change the variable, rerun the workflow to publish the new configuration.
4. Open the Pages URL once deployment completes. Solo and multiplayer options become available when the game connects to the server. If no server URL is configured, or the server is unreachable, the page displays an error. Solo play also requires the server.

Players must connect to the same server instance and enter the same lobby code to share an arena. Lobbies are stored in memory and disappear when the server restarts or their last player disconnects. The server is a prototype without authentication, access controls, or abuse protection; TLS protects transport but does not make it suitable for an untrusted public deployment without additional safeguards.

For static hosting outside the provided workflow, set `window.HOLLOW_SIGNAL_SERVER_URL` in `public/config.js` to the server's WebSocket URL before publishing. The default empty value connects to the same host serving the page, preserving local play. HTTPS pages require `wss://`, not `ws://`.

## Controls

The opening animation can be skipped with **Skip Intro**. It is omitted when the browser requests reduced motion.

Choose solo or create/join a lobby. Click the game to capture the mouse. Use **WASD** or the configurable **arrow-key** preset to move, **Space** to jump, the **mouse** to look, and hold **left click** to fire. Release Space before jumping again. Hold **Tab** for your map, items, stats, and team. Press **Esc** for the menu, settings, and leave option; the run continues while menus are open. The settings menu changes music and sound effects volume independently, graphics quality, horizontal field of view (70–120°, default 100°), movement preset, and mouse sensitivity; settings are stored in the browser. Music begins after your first interaction with the page, as required by browser audio policies. Touch controls are not supported.

Enemies spawn continuously, with the threat level rising every 30 seconds and a limit of 80 enemies (plus the final boss). Each enemy type has different size, health, speed, and damage. Three meadow guardians wait around the map: approach one to awaken it, avoid its telegraphed slam, and defeat it for a team-wide item. Three shrines charge while a living player stays nearby; each takes 12 seconds and gives the whole team a permanent item once per run. Gold markers on the Tab map show guardians and uncharged shrines. Hills can block shots. Health slowly regenerates after six seconds without damage. An opening case appears before the timer starts, followed by a case every three minutes. The entire lobby pauses while each living player opens and collects a randomly selected personal reward. There are no ground item drops. The run resumes when all living players collect their rewards; disconnecting players no longer hold up the case.

At 15 minutes, the fifth timed case opens; once it is collected, the giant cookie boss appears. Avoid its telegraphed slam and defeat it to win. In multiplayer, hold **E** near a fallen teammate for three uninterrupted seconds to revive them with half health; revives are unlimited while at least one teammate remains alive. The team loses when everyone is down. After a multiplayer run, the host can return everyone to the lobby to ready up again; solo can start another run directly. Players cannot join a run in progress, but may join the multiplayer lobby again after it resets.

Enemy models are generated in `public/enemy-models.js`, other player art is drawn in `getSprite`, and sound effects are synthesized in `sound` in `public/client.js`. The looping soundtrack is `public/music.mp3`; replace that file to change the music. Item names, colors, and effects are defined in `public/items.js`.

Run the game and server tests with `npm.cmd test` in PowerShell.
