const { loadEnvironment, getServerOptions } = require('./config');
const { createApp } = require('./app');
const { connectDatabase } = require('./dbConnection');

function listen(app, options) {
    return new Promise((resolve, reject) => {
        const server = app.listen(options.port, options.host, error => {
            if (error) return reject(error);
            resolve(server);
        });
    });
}

async function startServer({ connect = connectDatabase, logger = console, ...overrides } = {}) {
    loadEnvironment();
    const options = { ...getServerOptions(), ...overrides };
    const app = createApp({ logger });
    const database = await connect({ checkAdmin: true, logger });
    try {
        const server = await listen(app, options);
        logger.log(`Server is running on port ${server.address().port}`);
        return server;
    } catch (error) {
        try {
            await database.close();
        } catch (closeError) {
            logger.error('Failed to close MongoDB after startup failure:', closeError);
        }
        throw error;
    }
}

if (require.main === module) {
    startServer().catch(error => {
        console.error('Backend startup failed:', error.message);
        process.exitCode = 1;
    });
}

module.exports = { listen, startServer };
