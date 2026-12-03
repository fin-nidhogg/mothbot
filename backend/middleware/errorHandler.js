const requestErrors = {
    'entity.parse.failed': [400, 'Invalid JSON body.'],
    'entity.too.large': [413, 'Request body exceeds the 100kb limit.'],
    'charset.unsupported': [415, 'Unsupported request charset.'],
    'encoding.unsupported': [415, 'Unsupported request encoding.'],
    'request.size.invalid': [400, 'Invalid request body size.'],
    'request.aborted': [400, 'Request aborted.'],
};

function createErrorHandler(logger = console) {
    return (error, req, res, next) => {
        if (res.headersSent) return next(error);
        const [status, message] = Object.hasOwn(requestErrors, error.type)
            ? requestErrors[error.type]
            : [500, 'Internal server error.'];
        if (status === 500) {
            logger.error('Unhandled request error:', {
                method: req.method,
                path: req.originalUrl,
                type: error.type || 'internal',
                message: error.message,
            });
        }
        res.status(status).json({ error: message });
    };
}

module.exports = { createErrorHandler };
