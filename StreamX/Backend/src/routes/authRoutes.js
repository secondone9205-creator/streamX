import express from 'express';
import * as authCtrl from '../controllers/authController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/register', authCtrl.register);
router.post('/login', authCtrl.login);
router.get('/profile', protect, authCtrl.getProfile);
router.post('/logout', protect, authCtrl.logout);

export default router;
