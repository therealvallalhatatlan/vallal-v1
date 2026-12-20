# Vállalhatatlan Castle Server

Standalone Colyseus 0.18 server for the castle foyer. This service is separate from the Next.js/Vercel website because the game server needs a persistent Node.js process and WebSocket transport.

## Run locally

```bash
npm install
npm run dev
```

The server listens on port 2567. Its health endpoint is `/health`.

## Production build

```bash
npm install
npm run build
npm start
```

## Colyseus Cloud

This folder (`services/castle-server`) is the standalone backend project root. It follows the Colyseus Cloud structure: `defineServer()` in `src/app.config.ts`, a TypeScript entrypoint in `src/index.ts`, and `ecosystem.config.js`.

Build command: `npm run build`

PM2 entrypoint: `build/index.js`

## Website configuration

After deploying this server, add the following public environment variable to the Vercel project:

```env
NEXT_PUBLIC_COLYSEUS_URL=https://YOUR-COLYSEUS-SERVER
```

The browser SDK upgrades the connection to secure WebSockets automatically when given an HTTPS URL. Keep the Colyseus server on the same 0.18 release line.

Until the URL is configured, `/karacsony/kastely` stays in clearly labelled local demo mode. Demo figures and messages are illustrative and are not counted as real guests.
