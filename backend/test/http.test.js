const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.SECRET_KEY = 'test-only-hmac-key';
delete process.env.TRUST_PROXY;
const mongoose = require('mongoose');
mongoose.set('bufferCommands', false);
const { createApp } = require('../app');
const { createErrorHandler } = require('../middleware/errorHandler');
const { openServer, quietLogger } = require('../test-support/http');
const { adminFixture } = require('../test-support/admin');
const UserConsent = require('../models/UserConsents');
const DailyActiveUsers = require('../models/dailyActiveUsers');
const ScheduledMessage = require('../models/ScheduledMessage');
const MessageTemplate = require('../models/MessageTemplate');
const AdminAuditLog = require('../models/AdminAuditLog');

const app = () => createApp({ logger: quietLogger });

test('app factory does not connect to MongoDB or load an environment file', () => {
    assert.equal(mongoose.connection.readyState, 0);
    assert(!require.cache[require.resolve('../dbConnection')]);
    assert.equal(typeof app(), 'function');
    assert.equal(mongoose.connection.readyState, 0);
});

test('public pages, redirects and admin asset allowlist survive Express 5', async t => {
    const request = await openServer(t, app());
    for (const url of ['/', '/admin/login', '/admin-assets/styles.css', '/admin-assets/app.js']) {
        const response = await request(url);
        assert.equal(response.status, 200, url);
        assert(!response.headers.has('x-powered-by'));
        assert(response.headers.get('content-security-policy'));
        await response.text();
    }
    for (const url of ['/admin', '/admin/', '/admin/scheduled-messages', '/admin/scheduled-messages/']) {
        const response = await request(url);
        assert.equal(response.status, 302);
        assert.equal(response.headers.get('location'), '/admin/login');
        await response.text();
    }
    for (const asset of ['missing.js', 'constructor', '__proto__']) {
        const response = await request(`/admin-assets/${asset}`);
        assert.equal(response.status, 404);
        await response.text();
    }
});

test('missing or invalid HMAC is rejected before body validation', async t => {
    const request = await openServer(t, app());
    const missing = await request('/user-stats/process-messages', { method: 'POST' });
    assert.equal(missing.status, 401);
    assert.equal((await missing.json()).error, 'Auth key missing.');
    const invalid = await request('/user-stats/process-messages', {
        method: 'POST', headers: { authorization: '00'.repeat(32) },
    });
    assert.equal(invalid.status, 403);
    await invalid.text();
});

test('all body-consuming bot API routes reject an omitted body with 400', async t => {
    const request = await openServer(t, app());
    const routes = [
        ['POST', '/user-stats/add'], ['POST', '/user-stats/process-messages'],
        ['POST', '/user-consent'], ['POST', '/general-stats/add'], ['POST', '/general-stats/active-users'],
        ['POST', '/scheduled-messages'], ['PUT', '/scheduled-messages/directory'],
        ['PUT', '/scheduled-messages/507f1f77bcf86cd799439011'],
        ['POST', '/scheduled-messages/507f1f77bcf86cd799439011/sent'],
    ];
    for (const [method, url] of routes) {
        const response = await request(url, { method, signed: true });
        assert.equal(response.status, 400, `${method} ${url}`);
        assert.equal((await response.json()).error, 'A JSON object body is required.');
    }
});

test('malformed, non-object and oversized bodies produce client errors', async t => {
    const request = await openServer(t, app());
    for (const body of ['{broken', '[]', 'null', '"text"']) {
        const response = await request('/user-stats/process-messages', {
            method: 'POST', signed: true, body, headers: { 'content-type': 'application/json' },
        });
        assert.equal(response.status, 400, body);
        assert.equal(typeof (await response.json()).error, 'string');
    }
    const plain = await request('/user-stats/process-messages', {
        method: 'POST', signed: true, body: '{}', headers: { 'content-type': 'text/plain' },
    });
    assert.equal(plain.status, 400);
    await plain.text();
    const oversized = await request('/user-stats/process-messages', {
        method: 'POST', signed: true, body: { content: 'x'.repeat(101 * 1024) },
    });
    assert.equal(oversized.status, 413);
    await oversized.text();
    const charset = await request('/user-stats/process-messages', {
        method: 'POST', signed: true, body: '{}', headers: { 'content-type': 'application/json; charset=iso-8859-1' },
    });
    assert.equal(charset.status, 415);
    await charset.text();
});

test('HMAC uses the original JSON bytes, including whitespace', async t => {
    const update = t.mock.method(UserConsent, 'findOneAndUpdate', async (filter, values) => {
        assert.deepEqual(filter, { userId: 'member-1' });
        assert.deepEqual(values, { consent: true });
        return { consent: true };
    });
    const request = await openServer(t, app());
    const body = '{\n  "userId": "member-1", "consent": true\n}';
    const response = await request('/user-consent', {
        method: 'POST', signed: true, body, headers: { 'content-type': 'application/json' },
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).consent, true);
    const canonicalSignature = crypto.createHmac('sha256', process.env.SECRET_KEY).update(JSON.stringify(JSON.parse(body))).digest('hex');
    const changed = await request('/user-consent', {
        method: 'POST', body, headers: { 'content-type': 'application/json', authorization: canonicalSignature },
    });
    assert.equal(changed.status, 403);
    await changed.text();
    assert.equal(update.mock.callCount(), 1);
});

test('user consent validates fields without touching the database', async t => {
    const update = t.mock.method(UserConsent, 'findOneAndUpdate', async () => { throw new Error('Unexpected database write'); });
    const request = await openServer(t, app());
    for (const body of [{}, { userId: {}, consent: true }, { userId: 'member', consent: 'true' }]) {
        const response = await request('/user-consent', { method: 'POST', signed: true, body });
        assert.equal(response.status, 400);
        await response.text();
    }
    assert.equal(update.mock.callCount(), 0);
});

test('bodyless GET retains the existing {} signing convention', async t => {
    t.mock.method(UserConsent, 'findOne', async filter => ({ consent: filter.userId === 'member' }));
    const request = await openServer(t, app());
    const response = await request('/user-consent/member', { signed: true });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { consent: true });
});

test('flat date query parameters still reach the statistics controller', async t => {
    const aggregate = t.mock.method(DailyActiveUsers, 'aggregate', async pipeline => {
        assert(pipeline[0].$match.date instanceof Date);
        return [{ totalActiveUsers: 7 }];
    });
    const request = await openServer(t, app());
    const response = await request('/general-stats/active-users?date=2026-12-01', { signed: true });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { totalActiveUsers: 7 });
    assert.equal(aggregate.mock.callCount(), 1);
});

test('message claim still accepts an omitted body and a configured worker ID', async t => {
    const workers = [];
    t.mock.method(ScheduledMessage, 'findOneAndUpdate', (filter, update) => {
        workers.push(update.$set.claimedBy);
        return { lean: async () => null };
    });
    const request = await openServer(t, app());
    for (const body of [undefined, { workerId: 'worker-26' }]) {
        const response = await request('/scheduled-messages/claim', { method: 'POST', body, signed: true });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { message: null });
    }
    assert.deepEqual(workers, ['discord-bot', 'worker-26']);
});

test('a bodyless delivery failure retains the default reason and retries', async t => {
    const message = { attempts: 1, save: async () => {} };
    t.mock.method(ScheduledMessage, 'findOne', async () => message);
    const request = await openServer(t, app());
    const response = await request('/scheduled-messages/message-1/failed', { method: 'POST', signed: true });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).retrying, true);
    assert.equal(message.lastError, 'Discord delivery failed');
    assert.equal(message.status, 'pending');
});

test('a sent message acknowledgement stores the Discord ID', async t => {
    const message = { occurrenceCount: 0, save: async () => {} };
    t.mock.method(ScheduledMessage, 'findOne', async () => message);
    const request = await openServer(t, app());
    const response = await request('/scheduled-messages/message-1/sent', {
        method: 'POST', signed: true, body: { discordMessageId: 'discord-message-1' },
    });
    assert.equal(response.status, 200);
    await response.json();
    assert.equal(message.status, 'sent');
    assert.equal(message.discordMessageId, 'discord-message-1');
    assert.equal(message.occurrenceCount, 1);
});

test('admin login, sessions, CSRF, scheduling, template queries and bodyless logout work together', async t => {
    const fixture = await adminFixture(t);
    const request = await openServer(t, app());
    const login = await request('/admin-api/auth/login', {
        method: 'POST', body: { username: fixture.user.username, password: fixture.password },
    });
    assert.equal(login.status, 200);
    const { csrfToken } = await login.json();
    const setCookie = login.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    const cookie = setCookie.split(';')[0];
    assert(!setCookie.includes('Secure'));
    const me = await request('/admin-api/auth/me', { headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).csrfToken, csrfToken);
    const unauthorized = await request('/admin-api/scheduled-messages');
    assert.equal(unauthorized.status, 401);
    await unauthorized.text();
    const csrfMissing = await request('/admin-api/scheduled-messages', { method: 'POST', headers: { cookie }, body: {} });
    assert.equal(csrfMissing.status, 403);
    await csrfMissing.text();
    const headers = { cookie, 'x-csrf-token': csrfToken };
    const empty = await request('/admin-api/scheduled-messages', { method: 'POST', headers });
    assert.equal(empty.status, 400);
    await empty.text();
    const create = t.mock.method(ScheduledMessage, 'create', async value => ({ _id: 'scheduled-1', ...value }));
    const scheduled = await request('/admin-api/scheduled-messages', {
        method: 'POST', headers,
        body: { name: 'Notice', guildId: 'guild', channelId: 'channel', content: 'Hello', scheduledFor: '2027-01-01T12:00:00Z' },
    });
    assert.equal(scheduled.status, 201);
    assert.equal((await scheduled.json()).message._id, 'scheduled-1');
    assert.equal(create.mock.callCount(), 1);
    let filter;
    let skipped;
    t.mock.method(MessageTemplate, 'find', value => {
        filter = value;
        return { sort: () => ({ skip: value => {
            skipped = value;
            return { limit: () => ({ lean: async () => [] }) };
        } }) };
    });
    t.mock.method(MessageTemplate, 'countDocuments', async () => 6);
    const templates = await request('/admin-api/message-templates?status=active&search=hello%2Bworld&page=2&limit=5', { headers: { cookie } });
    assert.equal(templates.status, 200);
    assert.equal(templates.headers.get('cache-control'), 'no-store');
    assert.equal((await templates.json()).pagination.page, 2);
    assert.equal(filter.status, 'active');
    assert.equal(filter.name.$regex, 'hello\\+world');
    assert.equal(skipped, 5);
    t.mock.method(MessageTemplate, 'findOne', () => ({ lean: async () => ({
        _id: 'source-template', name: 'Welcome', guildId: 'guild', content: 'Hello',
    }) }));
    t.mock.method(MessageTemplate, 'create', async value => ({ _id: 'copied-template', ...value }));
    const audit = t.mock.method(AdminAuditLog, 'create', async () => ({}));
    const duplicate = await request('/admin-api/message-templates/source-template/duplicate', { method: 'POST', headers });
    assert.equal(duplicate.status, 201);
    assert.equal((await duplicate.json()).template.name, 'Welcome (copy)');
    assert.equal(audit.mock.callCount(), 1);
    const logout = await request('/admin-api/auth/logout', { method: 'POST', headers });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/i);
    const expired = await request('/admin-api/auth/me', { headers: { cookie } });
    assert.equal(expired.status, 401);
    await expired.text();
});

test('invalid admin credentials do not issue a session cookie', async t => {
    const fixture = await adminFixture(t);
    const request = await openServer(t, app());
    const response = await request('/admin-api/auth/login', {
        method: 'POST', body: { username: fixture.user.username, password: 'wrong-password' },
    });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(fixture.session(), undefined);
    await response.text();
});

test('rejected async handlers reach the JSON error handler without leaking details', async t => {
    const express = require('express');
    const probe = express();
    const errors = [];
    probe.get('/reject', async () => { throw new Error('private database detail'); });
    probe.use(createErrorHandler({ error: (...args) => errors.push(args) }));
    const request = await openServer(t, probe);
    const response = await request('/reject');
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Internal server error.' });
    assert.equal(errors.length, 1);
});
