const router = require('express').Router();
const { authMiddleware } = require('../middleware/auth');
const { listMine, verify } = require('../controllers/certificateController');

router.get('/me',    authMiddleware, listMine);
router.get('/:code', verify);

module.exports = router;
