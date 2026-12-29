# Sky Loop multiplayer (phase 1: racing)

## Run locally
    npm install
    npm start
Open http://localhost:3000. For a custom port: `PORT=4000 npm start` (`.env.example` lists the variables; it is not loaded automatically).

## Play with friends
- Same Wi-Fi: they open http://YOUR-LAN-IP:3000.
- Internet: deploy to a Node host with WebSocket support (Render, Railway, Fly.io, a VPS). Build command `npm install`, start command `npm start`; the host sets PORT. Share the HTTPS URL.
- Run a single server instance: rooms live in memory.

## Test checklist (two browser windows, side by side)
Create a room, join by code, ready, start, check both jets move and ranks update, finish, rematch, leave, rejoin, close a tab mid-race, run a second room at the same time, then play a single-player mission.

## Phases still to build
2. Co-op. 3. Arena (weapons, respawn, scoring). 4. Sound settings, automatic reconnection, per-player jet and paint, mobile layout pass.
