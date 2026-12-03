const { hashPassword } = require('../services/passwordService');
const AdminUser = require('../models/AdminUser');
const AdminSession = require('../models/AdminSession');

async function adminFixture(t) {
    const password = 'correct-test-password';
    const user = {
        _id: '507f1f77bcf86cd799439011',
        username: 'test-admin',
        displayName: 'Test Admin',
        role: 'admin',
        active: true,
        passwordHash: await hashPassword(password),
        save: async () => {},
    };
    let session;
    t.mock.method(AdminUser, 'findOne', async filter => filter.username === user.username ? user : null);
    t.mock.method(AdminSession, 'create', async value => {
        session = { ...value, _id: '507f1f77bcf86cd799439012', lastSeenAt: new Date(), save: async () => {} };
        return session;
    });
    t.mock.method(AdminSession, 'findOne', filter => ({
        populate: async () => session?.tokenHash === filter.tokenHash && session.expiresAt > filter.expiresAt.$gt
            ? { ...session, userId: user }
            : null,
    }));
    t.mock.method(AdminSession, 'deleteOne', async filter => {
        if (session?._id === filter._id) session = null;
        return { deletedCount: 1 };
    });
    return { user, password, session: () => session };
}

module.exports = { adminFixture };
