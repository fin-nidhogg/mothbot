const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const moment = require('moment');
const mongoose = require('mongoose');
const { startTestMongoDB } = require('../test-support/mongodb');
const { openServer, quietLogger } = require('../test-support/http');
const { connectDatabase } = require('../dbConnection');
const { createApp } = require('../app');
const { hashPassword } = require('../services/passwordService');
const AdminUser = require('../models/AdminUser');
const AdminSession = require('../models/AdminSession');
const AdminAuditLog = require('../models/AdminAuditLog');
const UserConsent = require('../models/UserConsents');
const UserStats = require('../models/user_stats');
const GeneralStats = require('../models/general_stats');
const DailyActiveUsers = require('../models/dailyActiveUsers');
const DiscordDirectory = require('../models/DiscordDirectory');
const MessageTemplate = require('../models/MessageTemplate');
const ScheduledMessage = require('../models/ScheduledMessage');

let database;
let app;
const password = 'integration-password-only';
const guilds = [{
    id: 'guild', name: 'Test guild',
    channels: [{ id: 'channel', name: 'announcements', position: 1 }],
    roles: [{ id: 'role', name: 'member' }],
    members: [{ id: 'member', displayName: 'Test member' }],
}];
const message = overrides => ({
    name: 'Test notice', guildId: 'guild', channelId: 'channel', content: 'Hello',
    scheduledFor: new Date(Date.now() - 60000).toISOString(), ...overrides,
});

before(async () => {
    database = await startTestMongoDB();
    Object.assign(process.env, database.environment, { NODE_ENV: 'test', SECRET_KEY: 'integration-hmac-key' });
    delete process.env.TRUST_PROXY;
    app = createApp();
    await connectDatabase({ logger: quietLogger });
    await Promise.all(mongoose.modelNames().map(name => mongoose.model(name).init()));
}, { timeout: 45000 });

beforeEach(async () => {
    await Promise.all(mongoose.modelNames().map(name => mongoose.model(name).deleteMany({})));
});

after(async () => {
    try { await mongoose.disconnect(); }
    finally { await database?.stop(); }
});

async function api(t) {
    const request = await openServer(t, app);
    return async (url, options = {}, expected = 200) => {
        const response = await request(url, { signed: true, ...options });
        const body = response.status === 204 ? null : await response.json();
        assert.equal(response.status, expected, `${url}: ${JSON.stringify(body)}`);
        return { body, response };
    };
}

async function login(request) {
    const user = await AdminUser.create({
        username: 'test-admin', displayName: 'Test admin', passwordHash: await hashPassword(password),
    });
    const { body, response } = await request('/admin-api/auth/login', {
        method: 'POST', body: { username: 'test-admin', password },
    });
    return {
        user,
        headers: { cookie: response.headers.get('set-cookie').split(';')[0], 'x-csrf-token': body.csrfToken },
    };
}

test('backend connects with SCRAM credentials and creates the real model indexes', async t => {
    assert.equal(mongoose.connection.name, 'mothbot_integration');
    assert.equal(mongoose.get('strictQuery'), true);
    const { version } = await mongoose.connection.db.admin().serverInfo();
    t.diagnostic(`Mongoose ${mongoose.version}; MongoDB ${version}`);
    const indexes = await AdminSession.collection.indexes();
    assert(indexes.some(index => index.key.expiresAt === 1 && index.expireAfterSeconds === 0));
    assert(indexes.some(index => index.key.tokenHash === 1 && index.unique));
    const scheduleIndexes = await ScheduledMessage.collection.indexes();
    assert(scheduleIndexes.some(index => index.key.status === 1 && index.key.scheduledFor === 1));
});

test('consent upserts return the saved boolean and preserve unique users and timestamps', async t => {
    const request = await api(t);
    for (const consent of [true, false]) {
        const { body } = await request('/user-consent', { method: 'POST', body: { userId: 'member', consent } });
        assert.equal(body.consent, consent);
        const saved = await UserConsent.findOne({ userId: 'member' });
        assert.equal(saved.consent, consent);
        assert(saved.createdAt instanceof Date);
        assert(saved.updatedAt instanceof Date);
    }
    assert.equal(await UserConsent.countDocuments(), 1);
    assert.equal((await request('/user-consent/member')).body.consent, false);
    await assert.rejects(UserConsent.create({ userId: 'member', consent: true }), { code: 11000 });
});

test('user and general statistics upserts return incremented counts and schema defaults', async t => {
    const request = await api(t);
    const stats = { guildId: 'guild', channelId: 'channel', channelName: 'general', userId: 'member', username: 'member', nickname: 'Test member' };
    for (const count of [1, 2]) {
        const user = (await request('/user-stats/add', { method: 'POST', body: stats })).body.data;
        assert.equal(user.messageCount, count);
        assert.equal(user.nickname, stats.nickname);
        assert.equal(user.dateString, moment().format('YYYYMMDD'));
        assert(!Number.isNaN(new Date(user.date).getTime()));
        const general = (await request('/general-stats/add', { method: 'POST', body: stats })).body.data;
        assert.equal(general.messageCount, count);
        assert(general.createdAt);
    }
    assert.equal(await UserStats.countDocuments(), 1);
    assert.equal(await GeneralStats.countDocuments(), 1);
    const { body } = await request('/user-stats/stats?userid=member');
    assert.equal(body[0].messageCount, 2);
});

test('native driver bulkWrite persists dates and counts used by statistics aggregations', async t => {
    const request = await api(t);
    const payload = {
        userId: 'member', guildId: 'guild', messages: [
            { channelId: 'a', channelName: 'Alpha', username: 'member', createdAt: '2026-01-10T12:00:00Z' },
            { channelId: 'a', channelName: 'Alpha', username: 'member', createdAt: '2026-01-10T13:00:00Z' },
            { channelId: 'b', channelName: 'Beta', username: 'member', createdAt: '2026-01-11T12:00:00Z' },
        ],
    };
    await request('/user-stats/process-messages', { method: 'POST', body: payload }, 403);
    assert.equal(await UserStats.countDocuments(), 0);
    await UserConsent.create({ userId: 'member', consent: true });
    await request('/user-stats/process-messages', { method: 'POST', body: payload });
    await request('/user-stats/process-messages', { method: 'POST', body: { ...payload, messages: [payload.messages[0]] } });
    const rows = await UserStats.find({}).sort({ channelId: 1 }).lean();
    assert.deepEqual(rows.map(row => row.messageCount), [3, 1]);
    assert(rows.every(row => row.date instanceof Date));
    const { body } = await request('/user-stats/top-channels?userid=member&start=20260110&end=20260111');
    assert.equal(body.totalMessageCount, 4);
    assert.deepEqual(body.topChannels, [{ messageCount: 3, channelName: 'Alpha' }, { messageCount: 1, channelName: 'Beta' }]);
    const filtered = await request('/user-stats/stats?userid=member&start=20260110&end=20260110');
    assert.equal(filtered.body.length, 1);
    const deleted = await request('/user-stats/delete-user/member', { method: 'DELETE' });
    assert.equal(deleted.body.deletedStats, 2);
    assert.equal(await UserStats.countDocuments(), 0);
});

test('daily active user date casting, upserts and aggregation preserve the existing maximum behavior', async t => {
    const request = await api(t);
    for (const activeUsers of [3, 7]) {
        const { body } = await request('/general-stats/active-users', {
            method: 'POST', body: { date: '2026-01-10', activeUsers },
        });
        assert.equal(body.data.activeUsers, activeUsers);
    }
    await request('/general-stats/active-users', { method: 'POST', body: { date: '2026-01-11', activeUsers: 5 } });
    assert.equal(await DailyActiveUsers.countDocuments(), 2);
    assert.equal((await request('/general-stats/active-users?date=2026-01-10')).body.totalActiveUsers, 7);
    assert.equal((await request('/general-stats/active-users?start=2026-01-10&end=2026-01-11')).body.totalActiveUsers, 7);
});

test('directory upserts cast and validate nested arrays and return the newest snapshot', async t => {
    const request = await api(t);
    const sync = await request('/scheduled-messages/directory', { method: 'PUT', body: { guilds } });
    assert.equal(sync.body.guildCount, 1);
    assert(sync.body.syncedAt);
    const stored = (await request('/scheduled-messages/directory')).body.guilds[0];
    assert.equal(stored.channels[0].name, 'announcements');
    assert.equal(stored.roles[0].position, 0);
    assert.equal(stored.members[0].displayName, 'Test member');
    assert.equal(stored._id, undefined);
    const errors = t.mock.method(console, 'error', () => {});
    await request('/scheduled-messages/directory', {
        method: 'PUT', body: { guilds: [{ id: 'invalid', channels: [{ id: 'channel' }] }] },
    }, 400);
    errors.mock.restore();
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(errors.mock.calls[0].arguments[1].name, 'ValidationError');
    assert.equal((await DiscordDirectory.findOne()).guilds[0].id, 'guild');
    assert.equal((await request('/scheduled-messages/directory', { method: 'PUT', body: { guilds: [] } })).body.guildCount, 0);
    assert.equal(await DiscordDirectory.countDocuments(), 1);
});

test('real admin sessions populate users, expire, revoke other sessions and log out', async t => {
    const request = await api(t);
    const { user, headers } = await login(request);
    const session = await AdminSession.findOne().populate('userId');
    assert.equal(session.userId.username, user.username);
    assert(session.expiresAt instanceof Date);
    assert((await AdminUser.findById(user._id)).lastLoginAt instanceof Date);
    assert.equal((await request('/admin-api/auth/me', { headers })).body.user.username, user.username);
    await request('/admin-api/message-templates', { method: 'POST', headers: { cookie: headers.cookie }, body: {} }, 403);
    await AdminSession.create({ userId: user._id, tokenHash: 'another-session', csrfToken: 'other', expiresAt: new Date(Date.now() + 3600000) });
    await request('/admin-api/auth/change-password', {
        method: 'POST', headers,
        body: { currentPassword: password, newPassword: 'new-integration-password', newPasswordConfirmation: 'new-integration-password' },
    });
    assert.equal(await AdminSession.countDocuments(), 1);
    await AdminSession.updateOne({ _id: session._id }, { $set: { expiresAt: new Date(Date.now() - 60000) } });
    await request('/admin-api/auth/me', { headers }, 401);
    const relogin = await request('/admin-api/auth/login', {
        method: 'POST', body: { username: user.username, password: 'new-integration-password' },
    });
    const renewed = {
        cookie: relogin.response.headers.get('set-cookie').split(';')[0],
        'x-csrf-token': relogin.body.csrfToken,
    };
    await request('/admin-api/auth/logout', { method: 'POST', headers: renewed }, 204);
    assert.equal(await AdminSession.countDocuments({ csrfToken: relogin.body.csrfToken }), 0);
    await request('/admin-api/auth/me', { headers: renewed }, 401);
});

test('template CRUD, version conflicts, duplication, archive/restore and audit logs persist', async t => {
    const request = await api(t);
    const { user, headers } = await login(request);
    await request('/scheduled-messages/directory', { method: 'PUT', body: { guilds } });
    const create = await request('/admin-api/message-templates', {
        method: 'POST', headers,
        body: { name: 'Welcome', guildId: 'guild', defaultChannelId: 'channel', content: 'Hello', embed: { title: 'Welcome', fields: [{ name: 'When', value: 'Today' }] } },
    }, 201);
    const template = create.body.template;
    assert.equal(template.__v, 0);
    assert.equal(template.createdBy, String(user._id));
    assert.equal(template.embed.fields[0].inline, false);
    const url = `/admin-api/message-templates/${template._id}`;
    const updated = (await request(url, { method: 'PUT', headers, body: { version: 0, name: 'Welcome edited' } })).body.template;
    assert.equal(updated.__v, 1);
    await request(url, { method: 'PUT', headers, body: { version: 0, name: 'Stale change' } }, 409);
    // Both editors loaded the same version; Mongoose must reject the losing save.
    const first = await MessageTemplate.findById(template._id);
    const second = await MessageTemplate.findById(template._id);
    first.description = 'First editor';
    second.description = 'Second editor';
    await first.save();
    await assert.rejects(second.save(), mongoose.Error.VersionError);
    assert.equal((await MessageTemplate.findById(template._id)).description, 'First editor');
    const duplicate = (await request(`${url}/duplicate`, { method: 'POST', headers }, 201)).body.template;
    assert.equal(duplicate.name, 'Welcome edited (copy)');
    assert.equal(duplicate.__v, 0);
    const archived = (await request(`${url}/archive`, { method: 'POST', headers, body: { version: first.__v } })).body.template;
    assert.equal(archived.status, 'archived');
    assert.equal(archived.__v, first.__v + 1);
    await request(`${url}/restore`, { method: 'POST', headers, body: { version: first.__v } }, 409);
    const restored = (await request(`${url}/restore`, { method: 'POST', headers, body: { version: archived.__v } })).body.template;
    assert.equal(restored.status, 'active');
    assert.equal(restored.__v, archived.__v + 1);
    const listed = (await request('/admin-api/message-templates?status=active&search=Welcome&limit=1&page=2', { headers })).body;
    assert.equal(listed.templates.length, 1);
    assert.equal(listed.pagination.total, 2);
    const audits = await AdminAuditLog.find({ targetId: template._id }).lean();
    assert.deepEqual(audits.map(log => log.action).sort(), ['template.active', 'template.archived', 'template.create', 'template.update']);
    assert(audits.every(log => log.actorId.equals(user._id) && log.createdAt instanceof Date));
    assert.equal(await AdminAuditLog.countDocuments({ action: 'template.duplicate' }), 1);
});

test('concurrent claims select the oldest due message once and acknowledgement clears claim fields', async t => {
    const request = await api(t);
    const oldest = (await request('/scheduled-messages', { method: 'POST', body: message({ scheduledFor: new Date(Date.now() - 120000) }) }, 201)).body.message;
    const later = (await request('/scheduled-messages', { method: 'POST', body: message() }, 201)).body.message;
    await request('/scheduled-messages', { method: 'POST', body: message({ scheduledFor: new Date(Date.now() + 3600000) }) }, 201);
    const first = (await request('/scheduled-messages/claim', { method: 'POST' })).body.message;
    assert.equal(first._id, oldest._id);
    const claims = await Promise.all(Array.from({ length: 6 }, (_, index) => request('/scheduled-messages/claim', { method: 'POST', body: { workerId: `worker-${index}` } })));
    const claimed = claims.map(result => result.body.message).filter(Boolean);
    assert.equal(claimed.length, 1);
    assert.equal(claimed[0]._id, later._id);
    assert(claimed.every(item => item.status === 'processing' && item.attempts === 1 && item.claimedAt));
    await request(`/scheduled-messages/${oldest._id}`, { method: 'PUT', body: { content: 'Cannot edit claimed' } }, 409);
    const sent = (await request(`/scheduled-messages/${oldest._id}/sent`, { method: 'POST', body: { discordMessageId: 'discord-id' } })).body.message;
    assert.equal(sent.status, 'sent');
    assert.equal(sent.discordMessageId, 'discord-id');
    assert.equal(sent.occurrenceCount, 1);
    assert.equal(sent.attempts, 0);
    assert.equal(sent.claimedAt, undefined);
    assert.equal(sent.claimedBy, undefined);
    const persisted = await ScheduledMessage.findById(oldest._id).lean();
    assert.equal(persisted.claimedBy, undefined);
    assert(persisted.sentAt instanceof Date);
    await request(`/scheduled-messages/${oldest._id}/sent`, { method: 'POST', body: { discordMessageId: 'duplicate' } }, 409);
});

test('stale claims recover, failures retry up to the limit, and saved messages can be rescheduled and deleted', async t => {
    const request = await api(t);
    const created = (await request('/scheduled-messages', { method: 'POST', body: message() }, 201)).body.message;
    const url = `/scheduled-messages/${created._id}`;
    await ScheduledMessage.updateOne({ _id: created._id }, { $set: { status: 'processing', attempts: 1, claimedAt: new Date(Date.now() - 360000), claimedBy: 'stale-worker' } });
    const reclaimed = (await request('/scheduled-messages/claim', { method: 'POST' })).body.message;
    assert.equal(reclaimed._id, created._id);
    assert.equal(reclaimed.attempts, 2);
    assert.equal(reclaimed.claimedBy, 'discord-bot');
    const failed = (await request(`${url}/failed`, { method: 'POST' })).body;
    assert.equal(failed.retrying, true);
    assert.equal(failed.message.status, 'pending');
    assert.equal(failed.message.lastError, 'Discord delivery failed');
    assert(new Date(failed.message.scheduledFor) > new Date());
    assert.equal((await ScheduledMessage.findById(created._id)).claimedAt, undefined);
    await ScheduledMessage.updateOne({ _id: created._id }, { $set: { status: 'processing', attempts: 5 } });
    const exhausted = (await request(`${url}/failed`, { method: 'POST', body: { error: 'Permanent failure' } })).body;
    assert.equal(exhausted.retrying, false);
    assert.equal(exhausted.message.status, 'failed');
    assert.equal((await ScheduledMessage.findById(created._id)).lastError, 'Permanent failure');
    const updated = (await request(url, { method: 'PUT', body: { content: 'Rescheduled', scheduledFor: new Date(Date.now() + 3600000) } })).body.message;
    assert.equal(updated.status, 'pending');
    assert.equal(updated.lastError, undefined);
    await request(url, { method: 'DELETE' }, 204);
    assert.equal(await ScheduledMessage.countDocuments(), 0);
    await request('/scheduled-messages/not-an-object-id', {}, 400);
});

test('recurring template snapshots preserve ObjectIds, nested content, dates and the next occurrence', async t => {
    const request = await api(t);
    const actor = new mongoose.Types.ObjectId();
    const template = await MessageTemplate.create({
        name: 'Weekly', guildId: 'guild', content: 'Template original', createdBy: actor, updatedBy: actor,
    });
    const payload = message({
        content: 'Scheduled snapshot', sourceTemplateId: String(template._id), sourceTemplateVersion: template.__v,
        embed: { title: 'Weekly', fields: [{ name: 'Week', value: 'One' }] },
        recurrence: { frequency: 'weekly', weekdays: [3], timeZone: 'Europe/Helsinki' },
    });
    await request('/scheduled-messages', { method: 'POST', body: { ...payload, sourceTemplateVersion: 999 } }, 409);
    const created = (await request('/scheduled-messages', { method: 'POST', body: payload }, 201)).body.message;
    const saved = await ScheduledMessage.findById(created._id);
    assert(saved.sourceTemplateId.equals(template._id));
    assert(saved.recurrence.anchor instanceof Date);
    assert.equal(saved.recurrence.interval, 1);
    assert.equal(saved.embed.fields[0].inline, false);
    template.content = 'Changed after scheduling';
    await template.save();
    assert.equal((await ScheduledMessage.findById(created._id)).content, 'Scheduled snapshot');
    await request('/scheduled-messages/claim', { method: 'POST' });
    await request(`/scheduled-messages/${created._id}/sent`, { method: 'POST', body: { discordMessageId: 'weekly-id' } }, 400);
    assert.equal((await ScheduledMessage.findById(created._id)).status, 'processing');
    const next = new Date(Date.now() + 7 * 86400000).toISOString();
    const delivered = (await request(`/scheduled-messages/${created._id}/sent`, {
        method: 'POST', body: { discordMessageId: 'weekly-id', nextScheduledFor: next },
    })).body.message;
    assert.equal(delivered.status, 'pending');
    assert.equal(delivered.scheduledFor, next);
    assert.equal(delivered.lastDiscordMessageId, 'weekly-id');
    assert.equal(delivered.occurrenceCount, 1);
    assert.equal(delivered.sourceTemplateName, 'Weekly');
    assert.equal(delivered.sentAt, undefined);
    assert.equal(delivered.claimedAt, undefined);
    assert.equal((await request('/scheduled-messages?status=pending')).body.messages.length, 1);
    await request('/scheduled-messages', {
        method: 'POST', body: message({ recurrence: { frequency: 'weekly', weekdays: [9], timeZone: 'Europe/Helsinki' } }),
    }, 400);
});
