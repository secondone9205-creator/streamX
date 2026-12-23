import authService from '../services/authService.js';

export const protect = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ message: 'Authentication required' });
        }

        const token = authHeader.split(' ')[1];
        const decoded = await authService.verifyToken(token);

        req.user = { id: decoded.userId, role: decoded.role };
        req.token = token;
        next();
    } catch (error) {
        return res.status(401).json({ message: error.message });
    }
};
