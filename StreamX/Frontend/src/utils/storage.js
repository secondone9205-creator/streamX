export const Storage = {
    save: (key, value) => {
        localStorage.setItem(key, JSON.stringify(value));
    },
    get: (key) => {
        const data = localStorage.getItem(key);
        return data ? JSON.parse(data) : null;
    },
    remove: (key) => {
        localStorage.removeItem(key);
    }
};

export const VideoStorage = {
    saveWatchLater: (videoId) => {
        const list = Storage.get('watch_later') || [];
        if (!list.includes(videoId)) {
            list.push(videoId);
            Storage.save('watch_later', list);
        }
    },
    removeWatchLater: (videoId) => {
        let list = Storage.get('watch_later') || [];
        list = list.filter(id => id !== videoId);
        Storage.save('watch_later', list);
    },
    isWatchLater: (videoId) => {
        const list = Storage.get('watch_later') || [];
        return list.includes(videoId);
    },
    saveProgress: (videoId, timestamp, duration) => {
        const progress = Storage.get('video_progress') || {};
        progress[videoId] = {
            timestamp,
            duration,
            percent: Math.round((timestamp / duration) * 100),
            updatedAt: Date.now()
        };
        Storage.save('video_progress', progress);
    },
    getProgress: (videoId) => {
        const progress = Storage.get('video_progress') || {};
        return progress[videoId] || null;
    },
    getContinueWatching: () => {
        const progress = Storage.get('video_progress') || {};
        return progress;
    },
    removeProgress: (videoId) => {
        const progress = Storage.get('video_progress') || {};
        delete progress[videoId];
        Storage.save('video_progress', progress);
    },
    saveDuration: (videoId, duration) => {
        const durations = Storage.get('video_durations') || {};
        durations[videoId] = duration;
        Storage.save('video_durations', durations);
    },
    getDuration: (videoId) => {
        const durations = Storage.get('video_durations') || {};
        return durations[videoId] || null;
    }
};

export const CustomVideoStorage = {
    saveVideo: (video) => {
        const videos = CustomVideoStorage.getVideos();
        const index = videos.findIndex(v => v.id === video.id);
        if (index !== -1) {
            videos[index] = video;
        } else {
            videos.push(video);
        }
        Storage.save('custom_videos', videos);
    },
    getVideos: () => {
        return Storage.get('custom_videos') || [];
    },
    deleteVideo: (videoId) => {
        const videos = CustomVideoStorage.getVideos().filter(v => v.id !== videoId);
        Storage.save('custom_videos', videos);
    }
};
