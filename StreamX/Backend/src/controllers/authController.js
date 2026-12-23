import prisma from '../config/db.js';
import authService from '../services/authService.js';
import cacheService from '../services/cacheService.js';

const profileCacheKey = (userId) => `user:profile:${userId}`;

export const register = async (req, res) => {
    try {
        const { email, password, name } = req.body;
        if (!email || !password || !name) {
            return res.status(400).json({ message: 'All fields (email, password, name) are required' });
        }
        if (!/^\S+@\S+\.\S+$/.test(email)) {
            return res.status(400).json({ message: 'Invalid email format' });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters long' });
        }

        const result = await authService.register(email, password, name);
        res.status(201).json(result);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const login = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }
        const result = await authService.login(email, password);
        res.status(200).json(result);
    } catch (error) {
        res.status(401).json({ message: error.message });
    }
};

export const getProfile = async (req, res) => {
    try {
        const cachedUser = await cacheService.getJson(profileCacheKey(req.user.id));
        if (cachedUser) return res.json(cachedUser);

        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
            select: { id: true, email: true, name: true, role: true },
        });
        if (!user) return res.status(404).json({ message: 'User not found' });
        await cacheService.setJson(profileCacheKey(req.user.id), user, 300);
        res.json(user);
    } catch (error) {
        console.error(`[Profile Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve user profile' });
    }
};

export const logout = async (req, res) => {
    try {
        const sessionRevoked = await authService.revokeToken(req.token);
        res.json({ success: true, sessionRevoked });
    } catch (error) {
        res.status(401).json({ message: 'Invalid or expired token' });
    }
};
