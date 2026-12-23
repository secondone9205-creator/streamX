import { redisClient } from '../config/redis.js';

class CacheService {
    isAvailable() {
        return Boolean(redisClient?.isReady);
    }

    async getJson(key) {
        if (!this.isAvailable()) return null;
        try {
            const value = await redisClient.get(key);
            return value ? JSON.parse(value) : null;
        } catch (error) {
            console.warn(`[Cache Read] ${error.message}`);
            return null;
        }
    }

    async setJson(key, value, ttlSeconds) {
        return this.set(key, JSON.stringify(value), ttlSeconds);
    }

    async set(key, value, ttlSeconds) {
        if (!this.isAvailable()) return false;
        try {
            await redisClient.set(key, value, { EX: ttlSeconds });
            return true;
        } catch (error) {
            console.warn(`[Cache Write] ${error.message}`);
            return false;
        }
    }

    async delete(key) {
        if (!this.isAvailable()) return false;
        try {
            await redisClient.del(key);
            return true;
        } catch (error) {
            console.warn(`[Cache Delete] ${error.message}`);
            return false;
        }
    }
}

export default new CacheService();
