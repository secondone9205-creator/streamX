import prisma from '../config/db.js';
import storageService from './storageService.js';

class VideoService {
    /**
     * Safely extracts the R2 object key from a full URL.
     * Handles query strings and different domain structures.
     */
    extractR2Key(url) {
        try {
            const parsedUrl = new URL(url);
            const path = parsedUrl.pathname;
            // Remove leading slash
            return path.startsWith('/') ? path.substring(1) : path;
        } catch (e) {
            // Fallback for non-standard URLs
            return url.split('/').pop()?.split('?')[0] || '';
        }
    }

    async getAllVideos({ category, search, page = 1, limit = 20, sort = 'recent' }) {
        const skip = (page - 1) * limit;
        const where = {};
        const orderBy = this.getVideoOrderBy(sort);

        if (category && category !== 'All') {
            where.category = category;
        }
        if (search) {
            where.OR = [
                { title: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
                { creator: { contains: search, mode: 'insensitive' } },
                { category: { contains: search, mode: 'insensitive' } },
            ];
        }

        const [videos, total] = await prisma.$transaction([
            prisma.video.findMany({
                where,
                orderBy,
                skip,
                take: parseInt(limit),
            }),
            prisma.video.count({ where }),
        ]);

        return {
            videos,
            total,
            page: parseInt(page),
            pages: Math.ceil(total / limit),
        };
    }

    async getFeaturedVideo() {
        const total = await prisma.video.count();
        if (total === 0) return null;

        const skip = Math.floor(Math.random() * total);
        return await prisma.video.findFirst({
            skip,
            orderBy: { createdAt: 'desc' },
        });
    }

    getVideoOrderBy(sort = 'recent') {
        switch (sort) {
            case 'views':
                return [
                    { views: 'desc' },
                    { createdAt: 'desc' },
                ];
            case 'longest':
                return [
                    { duration: { sort: 'desc', nulls: 'last' } },
                    { createdAt: 'desc' },
                ];
            case 'shortest':
                return [
                    { duration: { sort: 'asc', nulls: 'last' } },
                    { createdAt: 'desc' },
                ];
            case 'recent':
            default:
                return { createdAt: 'desc' };
        }
    }

    async getCreatorSuggestions({ search = '', limit = 8 }) {
        const normalizedSearch = String(search || '').trim().toLowerCase();
        const take = Math.min(Math.max(parseInt(limit) || 8, 1), 20);

        const videos = await prisma.video.findMany({
            where: normalizedSearch
                ? { creator: { contains: normalizedSearch, mode: 'insensitive' } }
                : {},
            select: { creator: true },
            orderBy: { createdAt: 'desc' },
            take: 250,
        });

        const seen = new Set();
        const suggestions = [];

        for (const video of videos) {
            const creators = String(video.creator || '')
                .split(',')
                .map(name => name.trim())
                .filter(Boolean);

            for (const creator of creators) {
                const key = creator.toLowerCase();
                if (seen.has(key)) continue;
                if (normalizedSearch && !key.includes(normalizedSearch)) continue;

                seen.add(key);
                suggestions.push(creator);
                if (suggestions.length >= take) return suggestions;
            }
        }

        return suggestions;
    }

    async getAllCreators() {
        const videos = await prisma.video.findMany({
            select: {
                creator: true,
                views: true,
                createdAt: true,
            },
            // Keep the newest activity first.  The Stars page uses this source
            // order to break ties for creators that do not have views yet.
            orderBy: { createdAt: 'desc' },
        });

        const creators = new Map();
        const stats = {};

        for (const video of videos) {
            String(video.creator || '')
                .split(',')
                .map(name => name.trim())
                .filter(Boolean)
                .forEach(name => {
                    const key = name.toLowerCase();
                    if (!creators.has(key)) creators.set(key, name);

                    const current = stats[key] || {
                        name,
                        count: 0,
                        views: 0,
                        latestUpload: null,
                    };
                    current.count += 1;
                    current.views += Number(video.views) || 0;
                    if (!current.latestUpload || video.createdAt > new Date(current.latestUpload)) {
                        current.latestUpload = video.createdAt;
                    }
                    stats[key] = current;
                });
        }

        const profiles = await prisma.creatorProfile.findMany({
            select: { name: true },
            // Profiles without videos still need a meaningful, non-alphabetical
            // order in the Stars showcases.
            orderBy: { createdAt: 'desc' },
        });

        profiles.forEach(profile => {
            const name = String(profile.name || '').trim();
            if (!name) return;
            const key = name.toLowerCase();
            if (!creators.has(key)) creators.set(key, name);
        });

        // Do not alphabetize here.  Ranking rows on the Stars page use this
        // chronological source order when their statistics are tied; the
        // dedicated A–Z control handles alphabetical browsing separately.
        const names = [...creators.values()];

        return { creators: names, stats };
    }

    async getCreatorAvatarsByNames(names = []) {
        const uniqueKeys = [...new Set(
            names
                .map(name => this.getCreatorNameKey(name))
                .filter(Boolean)
        )];

        if (uniqueKeys.length === 0) return {};

        const profiles = await prisma.creatorProfile.findMany({
            where: { nameKey: { in: uniqueKeys } },
            select: {
                nameKey: true,
                name: true,
                avatarUrl: true,
                avatarFocusX: true,
                avatarFocusY: true,
            },
        });

        const avatars = {};
        for (const profile of profiles) {
            if (profile.avatarUrl) {
                avatars[profile.nameKey] = {
                    name: profile.name,
                    avatarUrl: profile.avatarUrl,
                    focusX: profile.avatarFocusX ?? 50,
                    focusY: profile.avatarFocusY ?? 50,
                };
            }
        }
        return avatars;
    }

    async getSearchSuggestions({ search = '', limit = 8 }) {
        const normalizedSearch = String(search || '').trim().toLowerCase();
        const take = Math.min(Math.max(parseInt(limit) || 8, 1), 20);
        if (!normalizedSearch) return [];

        const videos = await prisma.video.findMany({
            where: {
                OR: [
                    { title: { contains: normalizedSearch, mode: 'insensitive' } },
                    { creator: { contains: normalizedSearch, mode: 'insensitive' } },
                    { category: { contains: normalizedSearch, mode: 'insensitive' } },
                ],
            },
            select: {
                title: true,
                creator: true,
                category: true,
                thumbnailUrl: true,
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
        });

        const seen = new Set();
        const suggestions = [];
        const pushSuggestion = (type, label, value = label, details = {}) => {
            const trimmedLabel = String(label || '').trim();
            const trimmedValue = String(value || '').trim();
            if (!trimmedLabel || !trimmedValue) return;

            const key = `${type}:${trimmedValue.toLowerCase()}`;
            if (seen.has(key)) return;
            if (!trimmedValue.toLowerCase().includes(normalizedSearch)) return;

            seen.add(key);
            suggestions.push({ type, label: trimmedLabel, value: trimmedValue, ...details });
        };

        for (const video of videos) {
            // Search results need a visual preview as well as the title so a
            // user can identify the exact upload before opening it.
            pushSuggestion('title', video.title, video.title, {
                thumbnailUrl: video.thumbnailUrl,
                creator: video.creator,
                category: video.category,
            });

            String(video.creator || '')
                .split(',')
                .map(name => name.trim())
                .filter(Boolean)
                .forEach(creator => pushSuggestion('creator', creator));

            pushSuggestion('genre', video.category);

            if (suggestions.length >= take) break;
        }

        const creatorNames = suggestions
            .filter(item => item.type === 'creator')
            .map(item => item.value);

        const avatarMap = await this.getCreatorAvatarsByNames(creatorNames);

        return suggestions.slice(0, take).map(item => {
            if (item.type !== 'creator') return item;
            const avatar = avatarMap[this.getCreatorNameKey(item.value)];
            return avatar?.avatarUrl
                ? {
                    ...item,
                    avatarUrl: avatar.avatarUrl,
                    avatarFocusX: avatar.focusX,
                    avatarFocusY: avatar.focusY,
                }
                : item;
        });
    }

    creatorMatches(value, target) {
        const normalizedTarget = String(target || '').trim().toLowerCase();
        if (!normalizedTarget) return false;

        return String(value || '')
            .split(',')
            .map(name => name.trim().toLowerCase())
            .some(name => name === normalizedTarget);
    }

    getCreatorNameKey(name) {
        return String(name || '').trim().toLowerCase();
    }

    async getStoredCreatorProfile(nameKey) {
        if (!nameKey) return null;
        return prisma.creatorProfile.findUnique({ where: { nameKey } });
    }

    async userCanEditCreatorProfile(userId, creatorName) {
        const candidateVideos = await prisma.video.findMany({
            where: {
                userId,
                creator: { contains: creatorName, mode: 'insensitive' },
            },
            select: { creator: true },
        });

        return candidateVideos.some(video => this.creatorMatches(video.creator, creatorName));
    }

    async upsertCreatorAvatar(name, avatarUrl, userId, focus = {}) {
        const creatorName = String(name || '').trim();
        if (!creatorName) throw new Error('Creator name is required');
        if (!avatarUrl) throw new Error('Avatar URL is required');
        if (!userId) throw new Error('Authentication required');

        const focusX = Math.min(100, Math.max(0, Number(focus.focusX ?? 50)));
        const focusY = Math.min(100, Math.max(0, Number(focus.focusY ?? 50)));
        const nameKey = this.getCreatorNameKey(creatorName);
        const profile = await prisma.creatorProfile.upsert({
            where: { nameKey },
            create: {
                name: creatorName,
                nameKey,
                avatarUrl,
                avatarFocusX: focusX,
                avatarFocusY: focusY,
                updatedBy: userId,
            },
            update: {
                name: creatorName,
                avatarUrl,
                avatarFocusX: focusX,
                avatarFocusY: focusY,
                updatedBy: userId,
            },
        });

        return profile;
    }

    async getCreatorProfile({ name }) {
        const creatorName = String(name || '').trim();
        if (!creatorName) throw new Error('Creator name is required');

        const candidateVideos = await prisma.video.findMany({
            where: {
                creator: { contains: creatorName, mode: 'insensitive' },
            },
            orderBy: { createdAt: 'desc' },
            take: 200,
        });

        const videos = candidateVideos.filter(video => this.creatorMatches(video.creator, creatorName));
        if (videos.length === 0) throw new Error('Creator not found');

        const canonicalName = String(videos[0].creator || '')
            .split(',')
            .map(item => item.trim())
            .find(item => item.toLowerCase() === creatorName.toLowerCase()) || creatorName;

        const storedProfile = await this.getStoredCreatorProfile(this.getCreatorNameKey(canonicalName));

        const categories = [...new Set(videos.map(video => video.category).filter(Boolean))];
        const totalViews = videos.reduce((sum, video) => sum + (Number(video.views) || 0), 0);
        const latestVideo = videos[0] || null;

        return {
            creator: {
                name: canonicalName,
                avatarUrl: storedProfile?.avatarUrl || null,
                avatarFocusX: storedProfile?.avatarFocusX ?? 50,
                avatarFocusY: storedProfile?.avatarFocusY ?? 50,
                videoCount: videos.length,
                totalViews,
                categories,
                latestUpload: latestVideo?.createdAt || null,
            },
            videos,
        };
    }

    async getVideoById(id) {
        const video = await prisma.video.findUnique({
            where: { id },
        });
        if (!video) throw new Error('Video not found');
        return video;
    }

    async createVideo(data, userId) {
        return await prisma.video.create({
            data: {
                ...data,
                userId,
                isCustom: true,
                views: 0,
            },
        });
    }

    async updateVideo(id, data, userId) {
        const video = await this.getVideoById(id);
        if (video.userId !== userId) throw new Error('Unauthorized to edit this video');

        return await prisma.video.update({
            where: { id },
            data,
        });
    }

    async updateMissingDuration(id, duration) {
        const normalizedDuration = Math.floor(Number(duration) || 0);
        if (normalizedDuration <= 0) throw new Error('Valid duration is required');

        const result = await prisma.video.updateMany({
            where: {
                id,
                duration: null,
            },
            data: {
                duration: normalizedDuration,
            },
        });

        if (result.count === 0) {
            return await this.getVideoById(id);
        }

        return await this.getVideoById(id);
    }

    async deleteVideo(id, userId) {
        const video = await this.getVideoById(id);
        if (video.userId !== userId) throw new Error('Unauthorized to delete this video');

        // const videoKey = this.extractR2Key(video.videoUrl);
        // const thumbKey = this.extractR2Key(video.thumbnailUrl);

        // if (videoKey) await storageService.deleteFile(videoKey);
        // if (thumbKey) await storageService.deleteFile(thumbKey);

        return await prisma.$transaction(async (tx) => {
            await tx.watchHistory.deleteMany({
                where: { videoId: id },
            });

            await tx.watchlist.deleteMany({
                where: { videoId: id },
            });

            return await tx.video.delete({
                where: { id },
            });
        });
    }

    async incrementView(id) {
        return await prisma.video.update({
            where: { id },
            data: {
                views: {
                    increment: 1,
                },
            },
        });
    }
}

export default new VideoService();
