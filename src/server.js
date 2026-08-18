'use strict';

const path = require('path');
const express = require('express');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

// Track connected SSE clients so we can broadcast to all of them.
const clients = new Set();
let eventId = 0;

app.use(express.static(path.join(__dirname, '..', 'public')));

// Simple JSON health endpoint, handy for readiness checks.
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', clients: clients.size, uptime: process.uptime() });
});

// The core Server-Sent Events endpoint. It keeps the HTTP connection open and
// streams `text/event-stream` messages until the client disconnects.
app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  // Tell the client how long to wait before reconnecting if the stream drops.
  res.write('retry: 3000\n\n');

  const client = { res };
  clients.add(client);

  sendEvent(client, 'welcome', {
    message: 'Connected to the SSE stream',
    clients: clients.size,
  });
  broadcast('presence', { clients: clients.size });

  req.on('close', () => {
    clients.delete(client);
    broadcast('presence', { clients: clients.size });
  });
});

function sendEvent(client, event, data) {
  eventId += 1;
  client.res.write(`id: ${eventId}\n`);
  client.res.write(`event: ${event}\n`);
  client.res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data) {
  for (const client of clients) {
    sendEvent(client, event, data);
  }
}

// Push a periodic "tick" event to every connected client. This is what makes
// the demo visibly stream data in real time.
const timer = setInterval(() => {
  broadcast('tick', {
    time: new Date().toISOString(),
    value: Math.round(Math.random() * 1000),
  });
}, 1000);
timer.unref?.();

function start(port = PORT) {
  return app.listen(port, HOST, () => {
    const bound = port === 0 ? '(ephemeral)' : port;
    // eslint-disable-next-line no-console
    console.log(`SSE server listening on http://${HOST}:${bound}`);
  });
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
