const path = require('node:path');
const dotenv = require('dotenv');

function loadEnvironment() {
    const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env.development';
    dotenv.config({ path: path.join(__dirname, envFile), quiet: true });
}

function getServerOptions(env = process.env) {
    const port = Number(env.SERVER_PORT || 9696);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error('SERVER_PORT must be an integer between 0 and 65535.');
    }
    return { host: env.SERVER_HOST || 'localhost', port };
}

module.exports = { loadEnvironment, getServerOptions };
