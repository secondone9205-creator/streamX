import { apiRequest } from './api.js';

export const userService = {
    async getWatchlist() {
        return await apiRequest('/user/watchlist');
    },

    async addToWatchlist(videoId) {
        return await apiRequest('/user/watchlist', {
            method: 'POST',
            body: { videoId },
        });
    },

    async removeFromWatchlist(videoId) {
        return await apiRequest('/user/watchlist', {
            method: 'DELETE',
            body: { videoId },
        });
    },

    async syncHistory(videoId, timestamp, duration) {
        return await apiRequest('/user/history', {
            method: 'POST',
            body: { videoId, timestamp, duration },
            silent: true,
        });
    },

    async getContinueWatching() {
        return await apiRequest('/user/continue-watching');
    },

    async removeFromHistory(videoId) {
        return await apiRequest('/user/history', {
            method: 'DELETE',
            body: { videoId },
        });
    }
};
