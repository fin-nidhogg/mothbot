const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'production';
process.env.SECRET_KEY = 'production-test-only-hmac-key';
process.env.TRUST_PROXY = '1';
const { createApp } = require('../app');
const { openServer, quietLogger } = require('../test-support/http');
const { adminFixture } = require('../test-support/admin');

test('production login uses a Secure __Host cookie behind a trusted HTTPS proxy', async t => {
    const fixture = await adminFixture(t);
    const request = await openServer(t, createApp({ logger: quietLogger }));
    const response = await request('/admin-api/auth/login', {
        method: 'POST', headers: { 'x-forwarded-proto': 'https' },
        body: { username: fixture.user.username, password: fixture.password },
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /^__Host-mothbot_admin_session=/);
    assert.match(cookie, /; Secure/i);
    assert.match(cookie, /; HttpOnly/i);
    assert.match(cookie, /; SameSite=Strict/i);
    assert.match(cookie, /; Path=\//i);
    assert(!/; Domain=/i.test(cookie));
    assert(response.headers.get('strict-transport-security'));
    await response.json();
    const page = await request('/admin/scheduled-messages/', { headers: { cookie: cookie.split(';')[0] } });
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    await page.text();
});
