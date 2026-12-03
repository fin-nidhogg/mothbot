const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

process.env.NODE_ENV = 'test';
process.env.SECRET_KEY = 'startup-test-only-key';
delete process.env.TRUST_PROXY;
const mongoose = require('mongoose');
const { createApp } = require('../app');
const { listen, startServer } = require('../server');
const { getServerOptions } = require('../config');
const { connectDatabase } = require('../dbConnection');
const { quietLogger } = require('../test-support/http');

test('importing the server does not connect to MongoDB', () => {
    assert.equal(mongoose.connection.readyState, 0);
});

test('server port validation accepts numeric ports and rejects socket paths or invalid numbers', () => {
    assert.deepEqual(getServerOptions({}), { host: 'localhost', port: 9696 });
    assert.deepEqual(getServerOptions({ SERVER_PORT: '0', SERVER_HOST: '127.0.0.1' }), { host: '127.0.0.1', port: 0 });
    for (const port of ['-1', '65536', '1.5', '/tmp/backend.sock', 'invalid']) {
        assert.throws(() => getServerOptions({ SERVER_PORT: port }), /SERVER_PORT/);
    }
});

test('the HTTP listener is started only after the database connection succeeds', async t => {
    const messages = [];
    let releaseDatabase;
    let started = false;
    const pending = startServer({
        port: 0, host: '127.0.0.1',
        logger: { ...quietLogger, log: message => messages.push(message) },
        connect: () => new Promise(resolve => { releaseDatabase = resolve; }),
    }).then(server => { started = true; return server; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(started, false);
    assert.equal(messages.length, 0);
    releaseDatabase({ close: async () => {} });
    const server = await pending;
    t.after(() => new Promise(resolve => server.close(resolve)));
    assert.equal(started, true);
    assert.match(messages[0], new RegExp(`port ${server.address().port}$`));
});

test('database startup failure rejects without a misleading listening message', async () => {
    const messages = [];
    await assert.rejects(startServer({
        port: 0, host: '127.0.0.1',
        logger: { ...quietLogger, log: message => messages.push(message) },
        connect: async () => { throw new Error('test database unavailable'); },
    }), /test database unavailable/);
    assert.equal(messages.length, 0);
});

test('an occupied HTTP port rejects startup and closes the database connection', async t => {
    const blocker = net.createServer();
    await new Promise(resolve => blocker.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => blocker.close(resolve)));
    let closed = false;
    const messages = [];
    await assert.rejects(startServer({
        port: blocker.address().port, host: '127.0.0.1',
        logger: { ...quietLogger, log: message => messages.push(message) },
        connect: async () => ({ close: async () => { closed = true; } }),
    }), { code: 'EADDRINUSE' });
    assert.equal(closed, true);
    assert.equal(messages.length, 0);
});

test('listen resolves the server handle after binding successfully', async t => {
    const server = await listen(createApp({ logger: quietLogger }), { port: 0, host: '127.0.0.1' });
    t.after(() => new Promise(resolve => server.close(resolve)));
    assert(server.address().port > 0);
});

test('the CLI exits with a failure status on invalid startup configuration', () => {
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        env: { NODE_ENV: 'test', SECRET_KEY: 'test-key', SERVER_PORT: 'invalid' },
        encoding: 'utf8', timeout: 5000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Backend startup failed: SERVER_PORT/);
    assert(!result.stdout.includes('Server is running'));
});

test('production startup rejects a missing authentication secret or invalid proxy configuration', () => {
    const previous = { NODE_ENV: process.env.NODE_ENV, SECRET_KEY: process.env.SECRET_KEY, TRUST_PROXY: process.env.TRUST_PROXY };
    try {
        process.env.NODE_ENV = 'production';
        delete process.env.SECRET_KEY;
        assert.throws(() => createApp(), /Missing production SECRET_KEY/);
        process.env.SECRET_KEY = 'test-key';
        process.env.TRUST_PROXY = 'true';
        assert.throws(() => createApp(), /TRUST_PROXY/);
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});

test('production database validation fails before attempting a connection', async t => {
    const keys = ['NODE_ENV', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_AUTH_MECHANISM', 'DB_AUTH_SOURCE', 'DB_USER', 'DB_PWD'];
    const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    const connect = t.mock.method(mongoose, 'connect', async () => { throw new Error('Unexpected connection'); });
    try {
        process.env.NODE_ENV = 'production';
        for (const key of keys.slice(1)) delete process.env[key];
        await assert.rejects(connectDatabase({ logger: quietLogger }), /Missing production database configuration/);
        assert.equal(connect.mock.callCount(), 0);
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});

test('database cleanup failure does not hide the original connection error', async t => {
    const original = new Error('test connection refused');
    const errors = [];
    t.mock.method(mongoose, 'connect', async () => { throw original; });
    t.mock.method(mongoose, 'disconnect', async () => { throw new Error('test cleanup failure'); });
    await assert.rejects(connectDatabase({ logger: { ...quietLogger, error: (...args) => errors.push(args) } }), error => error === original);
    assert.equal(errors.length, 1);
});
