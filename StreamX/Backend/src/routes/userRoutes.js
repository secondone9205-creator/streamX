import express from 'express';
import * as userCtrl from '../controllers/userController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protect);

router.post('/history', userCtrl.syncHistory);
router.get('/history', userCtrl.getHistory);
router.delete('/history', userCtrl.removeHistory);
router.get('/continue-watching', userCtrl.getContinueWatching);
router.post('/watchlist', userCtrl.addToWatchlist);
router.delete('/watchlist', userCtrl.removeFromWatchlist);
router.get('/watchlist', userCtrl.getWatchlist);

export default router;
