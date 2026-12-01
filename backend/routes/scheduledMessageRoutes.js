const { optionalJsonObject, requireJsonObject } = require('../middleware/jsonBody');
const router = require('express').Router();
const controller = require('../controllers/scheduledMessageController');
const directory = require('../controllers/discordDirectoryController');

router.use(require('../middleware/checkAuth'));
router.get('/', controller.list);
router.post('/', requireJsonObject, controller.create);
router.get('/directory', directory.get);
router.put('/directory', requireJsonObject, directory.sync);
router.post('/claim', optionalJsonObject, controller.claim);
router.get('/:id', controller.get);
router.put('/:id', requireJsonObject, controller.update);
router.delete('/:id', controller.remove);
router.post('/:id/sent', requireJsonObject, controller.sent);
router.post('/:id/failed', optionalJsonObject, controller.failed);
module.exports = router;
