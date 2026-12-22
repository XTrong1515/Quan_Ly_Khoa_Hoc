const { numericParams } = require('../middleware/numeric-params');
const router = numericParams(require('express').Router());
const { authMiddleware } = require('../middleware/auth');
const { updateDiscussion, deleteDiscussion, setResolved } = require('../controllers/discussionController');

router.put('/:id',          authMiddleware, updateDiscussion);
router.put('/:id/resolved', authMiddleware, setResolved);
router.delete('/:id',       authMiddleware, deleteDiscussion);

module.exports = router;
