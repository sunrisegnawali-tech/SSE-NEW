# SSE-NEW

A minimal **Server-Sent Events (SSE)** demo. An [Express](https://expressjs.com/)
server streams live events to a browser client over a single long-lived HTTP
connection using the [`EventSource`](https://developer.mozilla.org/docs/Web/API/EventSource)
API.

## What it does

- `GET /api/events` — an `text/event-stream` endpoint that pushes a `tick`
  event once per second, plus `welcome` and `presence` events.
- `GET /api/health` — a JSON health check reporting status, connected client
  count, and uptime.
- `/` — a small dashboard that connects to the stream and renders events live.

## Requirements

- Node.js >= 18 (developed against Node 22)

## Getting started

```bash
npm ci        # install dependencies from the lockfile
npm start     # start the server on http://localhost:3000
```

Then open http://localhost:3000 in a browser to watch events stream in.

For local development with auto-reload:

```bash
npm run dev
```

## Testing

```bash
npm test      # runs the built-in Node.js test runner
```

## Quick check

```bash
curl -N http://localhost:3000/api/events   # stream events (Ctrl-C to stop)
curl http://localhost:3000/api/health      # health JSON
```

## Cloud Agent environment

This repository ships a [`.cursor/environment.json`](.cursor/environment.json)
so Cursor Cloud Agents can boot it automatically:

- `install`: `npm ci`
- `terminals`: runs `npm start` (the SSE server) on port `3000`
