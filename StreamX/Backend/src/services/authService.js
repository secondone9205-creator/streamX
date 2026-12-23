import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import prisma from '../config/db.js';
import { AUTH_CONFIG } from '../config/auth.js';
import cacheService from './cacheService.js';

class AuthService {
    async register(email, password, name) {
        const existingUser = await prisma.user.findUnique({ where: { email } });
        if (existingUser) throw new Error('User already exists');

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = await prisma.user.create({
            data: { email, password: hashedPassword, name },
        });

        const token = this.generateToken(user.id, user.role);
        return { token, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
    }

    async login(email, password) {
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) throw new Error('Invalid credentials');

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) throw new Error('Invalid credentials');

        const token = this.generateToken(user.id, user.role);
        return { token, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
    }

    generateToken(userId, role) {
        return jwt.sign(
            { userId, role, jti: crypto.randomUUID() },
            AUTH_CONFIG.JWT_SECRET,
            { expiresIn: AUTH_CONFIG.TOKEN_EXPIRY }
        );
    }

    async verifyToken(token) {
        try {
            const decoded = jwt.verify(token, AUTH_CONFIG.JWT_SECRET);
            if (decoded.jti && await cacheService.getJson(`auth:revoked:${decoded.jti}`)) {
                throw new Error('Token has been revoked');
            }
            return decoded;
        } catch (error) {
            throw new Error('Invalid or expired token');
        }
    }

    async revokeToken(token) {
        const decoded = jwt.verify(token, AUTH_CONFIG.JWT_SECRET);
        if (!decoded.jti || !decoded.exp) return false;

        const ttlSeconds = Math.max(1, decoded.exp - Math.floor(Date.now() / 1000));
        return cacheService.set(`auth:revoked:${decoded.jti}`, '1', ttlSeconds);
    }
}

export default new AuthService();
