export function formatDuration(seconds) {
    if (!seconds || isNaN(seconds)) return '--:--';

    const s = Math.floor(seconds);
    const hours = Math.floor(s / 3600);
    const minutes = Math.floor((s % 3600) / 60);
    const secs = s % 60;

    const parts = [];
    if (hours > 0) {
        parts.push(`${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
    } else {
        parts.push(`${minutes}:${String(secs).padStart(2, '0')}`);
    }

    return parts[0];
}

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');

const getGoogleDriveFileId = (url) => {
    const filePathMatch = url.match(/(?:drive\.google\.com\/file|docs\.google\.com\/videos)\/d\/([^/?]+)/);
    if (filePathMatch) return filePathMatch[1];

    const queryMatch = url.match(/[?&]id=([^&]+)/);
    if (queryMatch) return queryMatch[1];

    return null;
};

const normalizeVideoSourceUrl = (url) => {
    const fileId = getGoogleDriveFileId(url);
    if (!fileId) return url;

    return `${API_BASE_URL}/api/videos/drive-stream/${encodeURIComponent(fileId)}`;
};

export async function getVideoDuration(videoUrl) {
    const seconds = await getVideoDurationSeconds(videoUrl);
    return seconds ? formatDuration(seconds) : null;
}

export async function getVideoDurationSeconds(videoUrl) {
    if (typeof videoUrl !== 'string') return null;

    const source = videoUrl.trim();
    if (!source || source === 'undefined' || source === 'null') return null;

    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.src = normalizeVideoSourceUrl(source);
        video.muted = true;

        const cleanup = () => {
            video.removeAttribute('src');
            video.load();
        };

        const timeout = setTimeout(() => {
            cleanup();
            resolve(null);
        }, 5000);

        video.onloadedmetadata = () => {
            clearTimeout(timeout);
            const seconds = Number.isFinite(video.duration)
                ? Math.floor(video.duration)
                : null;
            cleanup();
            resolve(seconds && seconds > 0 ? seconds : null);
        };

        video.onerror = () => {
            clearTimeout(timeout);
            cleanup();
            resolve(null);
        };

        video.load();
    });
}
