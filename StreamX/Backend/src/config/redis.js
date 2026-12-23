import dotenv from 'dotenv';
import { createClient } from 'redis';

dotenv.config();

const redisUrl = process.env.REDIS_URL;

// Redis is opt-in so local development and deployments without Redis keep working.
export const redisClient = redisUrl
    ? createClient({
        url: redisUrl,
        socket: { connectTimeout: 5000, reconnectStrategy: false },
    })
    : null;

if (redisClient) {
    redisClient.on('error', (error) => console.error(`[Redis Error] ${error.message}`));
}

export const connectRedis = async () => {
    if (!redisClient) {
        console.info('[Redis] Disabled (REDIS_URL is not configured)');
        return false;
    }

    try {
        if (!redisClient.isOpen) await redisClient.connect();
        console.info('[Redis] Connected');
        return true;
    } catch (error) {
        console.warn(`[Redis] Unavailable; continuing without cache: ${error.message}`);
        return false;
    }
};

export const disconnectRedis = async () => {
    if (redisClient?.isOpen) await redisClient.quit();
};
