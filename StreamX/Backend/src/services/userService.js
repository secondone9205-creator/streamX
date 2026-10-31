import prisma from '../config/db.js';

class UserService {
    async addToWatchlist(userId, videoId) {
        return await prisma.watchlist.upsert({
            where: {
                userId_videoId: { userId, videoId },
            },
            update: {},
            create: { userId, videoId },
        });
    }

    async removeFromWatchlist(userId, videoId) {
        return await prisma.watchlist.delete({
            where: {
                userId_videoId: { userId, videoId },
            },
        });
    }

    async getWatchlist(userId) {
        const list = await prisma.watchlist.findMany({
            where: { userId },
            include: { video: true },
        });
        return list.map(item => item.video);
    }

    async syncHistory(userId, videoId, timestamp, duration) {
        let percent = 0;
        if (duration > 0) {
            percent = Math.round((timestamp / duration) * 100);
        }
        percent = Math.max(0, Math.min(100, percent));

        return await prisma.watchHistory.upsert({
            where: {
                userId_videoId: { userId, videoId },
            },
            update: {
                timestamp,
                duration,
                percent,
            },
            create: {
                userId,
                videoId,
                timestamp,
                duration,
                percent,
            },
        });
    }

    async getHistory(userId) {
        return await prisma.watchHistory.findMany({
            where: { userId },
            include: { video: true },
            orderBy: { updatedAt: 'desc' },
        });
    }

    async removeHistory(userId, videoId) {
        return await prisma.watchHistory.deleteMany({
            where: { userId, videoId },
        });
    }
}

export default new UserService();
