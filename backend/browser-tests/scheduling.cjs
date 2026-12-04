const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { chromium } = require('playwright');

let browser;
let server;
let base;
before(async () => {
    const app = express();
    const directory = path.join(__dirname, '..', 'admin-public');
    app.use('/admin-assets', express.static(directory));
    app.get('/', (req, res) => res.sendFile(path.join(directory, 'index.html')));
    server = await new Promise(resolve => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch();
});
after(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
});

async function openEditor(t) {
    const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Helsinki' });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const writes = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, [], 'No uncaught browser errors'));
    await page.route('https://**', route => route.abort());
    await page.route('**/admin-api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() !== 'GET') {
            writes.push({ path: url.pathname, body: request.postDataJSON(), csrf: request.headers()['x-csrf-token'] });
            await route.fulfill({ json: { message: {}, template: {} } });
        } else if (url.pathname.endsWith('/me')) {
            await route.fulfill({ json: { csrfToken: 'browser-test-csrf', user: { displayName: 'Test admin' } } });
        } else if (url.pathname.endsWith('/directory')) {
            await route.fulfill({ json: { syncedAt: null, guilds: [{
                id: 'guild', name: 'Test guild', channels: [{ id: 'channel', name: 'announcements' }], roles: [], members: [],
            }] } });
        } else {
            await route.fulfill({ json: { messages: [], templates: [], pagination: { total: 0 } } });
        }
    });
    await page.goto(base);
    await page.locator('#guildId').selectOption('guild');
    await page.locator('#channelId').selectOption('channel');
    await page.locator('#name').fill('Test announcement');
    await page.locator('#messageEditor').fill('Hello from the browser test');
    return { page, writes };
}

async function save(page) {
    const response = page.waitForResponse(response => response.request().method() === 'POST');
    await page.locator('#submit').click();
    await response;
}

test('fresh page schedules a message without needing Reset', async t => {
    const { page, writes } = await openEditor(t);
    assert.deepEqual(await page.locator('#form :invalid').evaluateAll(fields => fields.map(field => field.id)), []);
    await save(page);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].path, '/admin-api/scheduled-messages');
    assert.equal(writes[0].body.content, 'Hello from the browser test');
    assert.equal(writes[0].csrf, 'browser-test-csrf');
});

test('missing visible fields show a useful error and preserve the draft', async t => {
    const { page, writes } = await openEditor(t);
    await page.locator('#name').fill('');
    await page.locator('#submit').click();
    assert.match(await page.locator('#notice').innerText(), /Internal name/i);
    assert.equal(await page.locator('#name').evaluate(field => document.activeElement === field), true);
    assert.equal(writes.length, 0);
    assert.equal(await page.locator('#messageEditor').innerText(), 'Hello from the browser test');
    await page.locator('#name').fill('Fixed without Reset');
    await save(page);
    assert.equal(writes.length, 1);
});

test('inactive embed and recurrence fields cannot block a text message', async t => {
    const { page, writes } = await openEditor(t);
    await page.locator('[name=messageType][value=embed]').check();
    await page.locator('#description').fill('Embed draft');
    await page.locator('#embedFields details').last().locator('summary').click();
    await page.locator('#imageUrl').fill('not-a-url');
    await page.locator('[name=messageType][value=text]').check();
    await page.locator('#recurrenceEnabled').check();
    await page.locator('#recurrenceInterval').fill('0');
    await page.locator('#recurrenceEnabled').uncheck();
    await save(page);
    assert.equal(writes[0].body.embed, null);
    assert.equal(writes[0].body.recurrence, null);
});

test('invalid fields inside collapsed details are revealed and explained', async t => {
    const { page, writes } = await openEditor(t);
    await page.locator('[name=messageType][value=embed]').check();
    await page.locator('#description').fill('Embed draft');
    const details = page.locator('#embedFields details').last();
    await details.locator('summary').click();
    await page.locator('#imageUrl').fill('not-a-url');
    await details.locator('summary').click();
    await page.locator('#submit').click();
    assert.equal(await details.getAttribute('open'), '');
    assert.match(await page.locator('#notice').innerText(), /Image URL/i);
    assert.equal(writes.length, 0);
    await page.locator('#imageUrl').fill('');
    await save(page);
});

test('template mode requires its name but does not require a schedule or channel', async t => {
    const { page, writes } = await openEditor(t);
    await page.locator('[data-view=templates]').click();
    await page.locator('#createTemplateButton').click();
    await page.locator('#guildId').selectOption('guild');
    await page.locator('#messageEditor').fill('Template content');
    await page.locator('#submit').click();
    assert.match(await page.locator('#notice').innerText(), /Template name/i);
    await page.locator('#templateName').fill('Saved template');
    await save(page);
    assert.equal(writes[0].path, '/admin-api/message-templates');
    assert.equal(writes[0].body.name, 'Saved template');
    await page.locator('[data-view=create]').click();
    assert.equal(await page.locator('#templateName').isDisabled(), true);
});

test('date and time picker confirms with OK and cancellation preserves the selected time', async t => {
    const { page, writes } = await openEditor(t);
    const selected = await page.locator('#scheduledFor').inputValue();
    await page.locator('#schedulePickerButton').click();
    await page.locator('#scheduleDate').fill('2030-06-15');
    await page.locator('#scheduleTime').fill('16:45');
    await page.locator('#cancelSchedule').click();
    assert.equal(await page.locator('#scheduledFor').inputValue(), selected);
    await page.locator('#schedulePickerButton').click();
    await page.locator('#scheduleDate').fill('2030-06-15');
    await page.locator('#scheduleTime').fill('16:45');
    await page.locator('#confirmSchedule').click();
    assert.equal(await page.locator('#scheduleDialog').evaluate(dialog => dialog.open), false);
    assert.equal(await page.locator('#scheduledFor').inputValue(), '2030-06-15T16:45');
    assert.match(await page.locator('#scheduleSummary').innerText(), /16:45/);
    assert.equal(writes.length, 0, 'OK only confirms the time; it does not schedule a message');
    await save(page);
    assert.equal(writes[0].body.scheduledFor, '2030-06-15T13:45:00.000Z');
});

test('date picker rejects past times and Escape cancels changes', async t => {
    const { page, writes } = await openEditor(t);
    const selected = await page.locator('#scheduledFor').inputValue();
    await page.locator('#schedulePickerButton').click();
    await page.locator('#scheduleDate').fill('2000-01-01');
    await page.locator('#confirmSchedule').click();
    assert.equal(await page.locator('#scheduleDialog').evaluate(dialog => dialog.open), true);
    assert.equal(await page.locator('#scheduledFor').inputValue(), selected);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#scheduleDialog').evaluate(dialog => dialog.open), false);
    assert.equal(writes.length, 0);
});

test('server errors preserve the draft and re-enable saving for a retry', async t => {
    const { page, writes } = await openEditor(t);
    await page.route('**/admin-api/scheduled-messages', async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        await route.fulfill({ status: 503, json: { error: 'Please try again.' } });
    });
    await save(page);
    await page.waitForFunction(() => !document.getElementById('submit').disabled);
    assert.match(await page.locator('#notice').innerText(), /Please try again/);
    assert.equal(await page.locator('#name').inputValue(), 'Test announcement');
    await page.unroute('**/admin-api/scheduled-messages');
    await save(page);
    assert.equal(writes.length, 1);
});

test('date picker fits on a mobile viewport and supports keyboard confirmation', async t => {
    const { page } = await openEditor(t);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator('#schedulePickerButton').focus();
    await page.keyboard.press('Enter');
    const box = await page.locator('#scheduleDialog').boundingBox();
    assert(box.x >= 0 && box.x + box.width <= 375);
    await page.locator('#scheduleDate').fill('2030-06-15');
    await page.locator('#scheduleTime').fill('16:45');
    await page.locator('#confirmSchedule').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#scheduledFor').inputValue(), '2030-06-15T16:45');
});
