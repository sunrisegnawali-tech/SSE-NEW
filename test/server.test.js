'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { start } = require('../src/server');

function request(port, pathName) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const req = http.get({ host: '127.0.0.1', port, path: pathName }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
        // For the SSE stream, resolve once we have the first event so the
        // long-lived connection does not block the test.
        if (pathName === '/api/events' && /event: welcome\ndata: /.test(body)) {
          done({ status: res.statusCode, headers: res.headers, body });
          req.destroy();
        }
      });
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body }));
      res.on('close', () => done({ status: res.statusCode, headers: res.headers, body }));
    });
    // Deliberately aborting the long-lived SSE stream surfaces as ECONNRESET;
    // ignore it once we have already captured the response.
    req.on('error', (err) => {
      if (!settled) reject(err);
    });
  });
}

test('health endpoint returns ok', async () => {
  const server = start(0);
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const res = await request(port, '/api/health');
    assert.strictEqual(res.status, 200);
    const json = JSON.parse(res.body);
    assert.strictEqual(json.status, 'ok');
  } finally {
    server.close();
  }
});

test('SSE endpoint streams a welcome event', async () => {
  const server = start(0);
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  try {
    const res = await request(port, '/api/events');
    assert.strictEqual(res.status, 200);
    assert.match(res.headers['content-type'], /text\/event-stream/);
    assert.match(res.body, /event: welcome/);
    assert.match(res.body, /Connected to the SSE stream/);
  } finally {
    server.close();
  }
});
