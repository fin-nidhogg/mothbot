const mongoose = require('mongoose');

async function connectDatabase({ checkAdmin = false, logger = console } = {}) {
    const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_AUTH_MECHANISM', 'DB_AUTH_SOURCE', 'DB_USER', 'DB_PWD'];
    if (process.env.NODE_ENV === 'production') {
        const missing = required.filter(key => !process.env[key]);
        if (missing.length) throw new Error(`Missing production database configuration: ${missing.join(', ')}`);
    }

    mongoose.set('strictQuery', true);
    const user = encodeURIComponent(process.env.DB_USER || '');
    const password = encodeURIComponent(process.env.DB_PWD || '');
    const database = encodeURIComponent(process.env.DB_NAME || '');
    const authMechanism = encodeURIComponent(process.env.DB_AUTH_MECHANISM || 'SCRAM-SHA-256');
    const authSource = encodeURIComponent(process.env.DB_AUTH_SOURCE || 'admin');
    const uri = `mongodb://${user}:${password}@${process.env.DB_HOST}:${process.env.DB_PORT}/${database}?authMechanism=${authMechanism}&authSource=${authSource}`;
    try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    } catch (error) {
        try {
            await mongoose.disconnect();
        } catch (closeError) {
            logger.error('Failed to clean up MongoDB after connection failure:', closeError);
        }
        throw error;
    }

    const db = mongoose.connection;
    db.on('error', error => logger.error('MongoDB connection error:', error));
    db.on('disconnected', () => logger.log('Disconnected from MongoDB'));
    logger.log('Connected to MongoDB, using database:', db.name);
    if (checkAdmin) {
        try {
            const AdminUser = require('./models/AdminUser');
            if (!await AdminUser.exists({ active: true })) {
                logger.warn('WARNING: No active admin user exists. Run npm run admin:create with the appropriate environment.');
            }
        } catch (error) {
            logger.error('Could not check admin user availability:', error);
        }
    }
    return db;
}

module.exports = { connectDatabase };
