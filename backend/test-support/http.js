const crypto = require('node:crypto');

async function openServer(t, app) {
    const server = await new Promise((resolve, reject) => {
        const server = app.listen(0, '127.0.0.1', error => error ? reject(error) : resolve(server));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    return async (url, { method = 'GET', body, headers = {}, signed = false, ...options } = {}) => {
        headers = { ...headers };
        if (body !== undefined && typeof body !== 'string') {
            body = JSON.stringify(body);
            headers['content-type'] ??= 'application/json';
        }
        if (signed) {
            headers.authorization = crypto.createHmac('sha256', process.env.SECRET_KEY).update(body || '{}').digest('hex');
        }
        return fetch(base + url, {
            method, body, headers, redirect: 'manual', signal: AbortSignal.timeout(3000), ...options,
        });
    };
}

const quietLogger = { log() {}, warn() {}, error() {} };
module.exports = { openServer, quietLogger };
