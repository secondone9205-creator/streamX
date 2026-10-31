import { apiRequest } from './api.js';

export const videoService = {
    async fetchVideos(category = 'All', search = '', page = 1, limit = 12, sort = 'recent') {
        const query = new URLSearchParams({ category, search, page, limit, sort });
        return await apiRequest(`/videos?${query.toString()}`);
    },

    async fetchVideoById(id) {
        return await apiRequest(`/videos/${id}`);
    },

    async fetchFeaturedVideo() {
        return await apiRequest('/videos/featured/random');
    },

    async fetchCreatorSuggestions(search = '') {
        const query = new URLSearchParams({ search });
        return await apiRequest(`/videos/creators?${query.toString()}`);
    },

    async fetchAllCreators() {
        return await apiRequest('/videos/creators/all');
    },

    async fetchCreatorAvatars(names = []) {
        const uniqueNames = [...new Set(names.map(name => String(name || '').trim()).filter(Boolean))];
        if (uniqueNames.length === 0) return { avatars: {} };

        const query = new URLSearchParams({ names: uniqueNames.join(',') });
        return await apiRequest(`/videos/creators/avatars?${query.toString()}`);
    },

    async fetchSearchSuggestions(search = '') {
        const query = new URLSearchParams({ search });
        return await apiRequest(`/videos/suggestions?${query.toString()}`);
    },

    async fetchCreatorProfile(name) {
        return await apiRequest(`/videos/creator/${encodeURIComponent(name)}`);
    },

    async getCreatorAvatarUploadUrl(name, fileName, contentType) {
        return await apiRequest(`/videos/creator/${encodeURIComponent(name)}/avatar/upload`, {
            method: 'POST',
            body: { fileName, contentType },
        });
    },

    async updateCreatorAvatar(name, avatarUrl, focus = {}) {
        return await apiRequest(`/videos/creator/${encodeURIComponent(name)}/avatar`, {
            method: 'PATCH',
            body: {
                avatarUrl,
                focusX: focus.focusX,
                focusY: focus.focusY,
            },
        });
    },

    async uploadCreatorAvatarFile(name, file) {
        const { uploadUrl, publicUrl } = await this.getCreatorAvatarUploadUrl(
            name,
            file.name,
            file.type || 'image/jpeg'
        );

        const uploadResponse = await fetch(uploadUrl, {
            method: 'PUT',
            body: file,
            headers: {
                'Content-Type': file.type || 'image/jpeg',
            },
        });

        if (!uploadResponse.ok) {
            throw new Error('Failed to upload avatar image');
        }

        return await this.updateCreatorAvatar(name, publicUrl);
    },

    async getUploadUrl(fileName, contentType) {
        return await apiRequest('/videos/upload', {
            method: 'POST',
            body: { fileName, contentType },
        });
    },

    async saveVideo(videoData) {
        return await apiRequest('/videos/save', {
            method: 'POST',
            body: videoData,
        });
    },

    async updateVideo(id, videoData) {
        return await apiRequest(`/videos/${id}`, {
            method: 'PATCH',
            body: videoData,
        });
    },

    async updateVideoDuration(id, duration) {
        return await apiRequest(`/videos/${id}/duration`, {
            method: 'PATCH',
            body: { duration },
        });
    },

    async deleteVideo(id) {
        return await apiRequest(`/videos/${id}`, {
            method: 'DELETE',
        });
    },

    async incrementView(id) {
        return await apiRequest(`/videos/${id}/view`, {
            method: 'POST',
        });
    }
};
