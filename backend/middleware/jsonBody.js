function requireJsonObject(req, res, next) {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ error: 'A JSON object body is required.' });
    }
    next();
}

// A few existing actions deliberately allow an omitted body (default worker,
// failure reason or duplicate name). Normalize only those routes, after auth.
function optionalJsonObject(req, res, next) {
    const hasBody = Number(req.headers['content-length'] || 0) > 0 || Boolean(req.headers['transfer-encoding']);
    if (req.body === undefined && !hasBody) req.body = {};
    requireJsonObject(req, res, next);
}

module.exports = { requireJsonObject, optionalJsonObject };
