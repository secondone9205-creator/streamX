import { protect } from './authMiddleware.js';

export const admin = async (req, res, next) => {
    // Assumes protect middleware has already run and attached req.user
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Administrative access required' });
    }
    next();
};
