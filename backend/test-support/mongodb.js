const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { mongo: { MongoClient } } = require('mongoose');

async function unusedPort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    await new Promise(resolve => server.close(resolve));
    return port;
}

// Always starts a fresh local server: application environment files and databases
// are never used. Authentication exercises the backend's real SCRAM connection.
async function startTestMongoDB() {
    const port = await unusedPort();
    const directory = await mkdtemp(path.join(os.tmpdir(), 'mothbot-mongoose-'));
    const child = spawn(process.env.MONGOD_BINARY || 'mongod', [
        '--dbpath', directory, '--port', String(port), '--bind_ip', '127.0.0.1',
        '--nounixsocket', '--auth', '--wiredTigerCacheSizeGB', '0.25',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let spawnError;
    let ready = false;
    const capture = chunk => {
        output = (output + chunk).slice(-16000);
        ready ||= /"msg"\s*:\s*"Waiting for connections"/.test(output);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.on('error', error => { spawnError = error; });
    const closed = new Promise(resolve => child.once('close', resolve));
    async function stop() {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
            child.kill('SIGTERM');
            const force = setTimeout(() => child.kill('SIGKILL'), 10000);
            try { await closed; } finally { clearTimeout(force); }
        } else {
            await closed;
        }
        await rm(directory, { recursive: true, force: true });
    }

    const bootstrap = new MongoClient(`mongodb://127.0.0.1:${port}/admin`, {
        serverSelectionTimeoutMS: 500, connectTimeoutMS: 500, maxPoolSize: 1,
    });
    try {
        const deadline = Date.now() + 30000;
        while (true) {
            if (spawnError) throw new Error('Cannot start mongod; install MongoDB Server or set MONGOD_BINARY.', { cause: spawnError });
            if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Test mongod exited during startup:\n${output}`);
            if (Date.now() >= deadline) throw new Error(`Test mongod did not start:\n${output}`);
            // Wait for our own child to bind successfully before connecting.
            // A port collision must never send setup commands to another server.
            if (!ready) {
                await delay(100);
                continue;
            }
            try {
                await bootstrap.connect();
                break;
            } catch {
                await delay(100);
            }
        }
        const database = 'mothbot_integration';
        const username = 'integration-user';
        const password = `test:@/?#${randomBytes(24).toString('hex')}`;
        // The localhost exception only permits granting roles from admin. Use a
        // temporary administrator to create the application's restricted user.
        await bootstrap.db('admin').command({
            createUser: 'integration-bootstrap', pwd: password,
            roles: [{ role: 'root', db: 'admin' }],
            mechanisms: ['SCRAM-SHA-256'],
        });
        const administrator = new MongoClient(`mongodb://127.0.0.1:${port}/admin`, {
            auth: { username: 'integration-bootstrap', password }, maxPoolSize: 1,
        });
        try {
            await administrator.db('admin').command({
                createUser: username, pwd: password,
                roles: [{ role: 'readWrite', db: database }],
                mechanisms: ['SCRAM-SHA-256'],
            });
        } finally {
            await administrator.close();
        }
        return {
            stop,
            environment: {
                DB_HOST: '127.0.0.1', DB_PORT: String(port), DB_NAME: database,
                DB_AUTH_MECHANISM: 'SCRAM-SHA-256', DB_AUTH_SOURCE: 'admin',
                DB_USER: username, DB_PWD: password,
            },
        };
    } catch (error) {
        await stop();
        throw error;
    } finally {
        await bootstrap.close();
    }
}

module.exports = { startTestMongoDB };
