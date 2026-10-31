import { VideoStorage } from '../utils/storage.js';

const FALLBACK_THUMBNAIL = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 640 360%22%3E%3Crect width=%22640%22 height=%22360%22 fill=%22%23121212%22/%3E%3Ccircle cx=%22320%22 cy=%22180%22 r=%2254%22 fill=%22%23e50914%22/%3E%3Cpath d=%22M304 150v60l52-30z%22 fill=%22white%22/%3E%3C/svg%3E';
const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');

function formatDurationDisplay(duration) {
    if (duration === null || duration === undefined || duration === 'null' || duration === 'undefined') {
        return '--:--';
    }

    if (typeof duration === 'number' || /^\d+$/.test(String(duration).trim())) {
        const totalSeconds = Math.max(0, Math.floor(Number(duration) || 0));
        if (!totalSeconds) return '--:--';
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return hours > 0
            ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
            : `${minutes}:${String(seconds).padStart(2, '0')}`;
    }

    const value = String(duration).trim();
    return value && value !== '...' ? value : '--:--';
}

const isUsableUrl = (value) => {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    return trimmed !== '' && trimmed !== 'undefined' && trimmed !== 'null';
};

const getGoogleDriveFileId = (url) => {
    const filePathMatch = url.match(/(?:drive\.google\.com\/file|docs\.google\.com\/videos)\/d\/([^/?]+)/);
    if (filePathMatch) return filePathMatch[1];

    const queryMatch = url.match(/[?&]id=([^&]+)/);
    if (queryMatch) return queryMatch[1];

    return null;
};

const normalizePreviewUrl = (value) => {
    if (!isUsableUrl(value)) return '';

    const url = value.trim();
    const driveFileId = getGoogleDriveFileId(url);
    return driveFileId
        ? `${API_BASE_URL}/api/videos/drive-stream/${encodeURIComponent(driveFileId)}`
        : url;
};

export const normalizeThumbnailUrl = (value) => {
    if (!isUsableUrl(value)) return FALLBACK_THUMBNAIL;

    const url = value.trim();
    const driveFileId = getGoogleDriveFileId(url);
    if (driveFileId) {
        return `${API_BASE_URL}/api/videos/thumbnail/${encodeURIComponent(driveFileId)}`;
    }

    return url;
};

const escapeAttribute = (value = '') => String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const escapeHtml = (value = '') => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const parseCreators = (value) => String(value || '')
    .split(',')
    .map(name => name.trim())
    .filter(Boolean)
    .filter((name, index, names) => {
        return names.findIndex(item => item.toLowerCase() === name.toLowerCase()) === index;
    });

export const getCreatorInitials = (name) => String(name || '?')
    .split(/\s+/)
    .map(part => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

export const getCreatorNameKey = (name) => String(name || '').trim().toLowerCase();

export const normalizeCreatorAvatarMeta = (meta) => {
    if (!meta) return null;
    if (typeof meta === 'string') {
        return { avatarUrl: meta, focusX: 50, focusY: 50 };
    }
    return {
        avatarUrl: meta.avatarUrl || null,
        focusX: Math.min(100, Math.max(0, Number(meta.focusX ?? meta.avatarFocusX ?? 50))),
        focusY: Math.min(100, Math.max(0, Number(meta.focusY ?? meta.avatarFocusY ?? 50))),
    };
};

export const renderCreatorMediaHtml = (name, meta, className = 'creator-media-img') => {
    const data = normalizeCreatorAvatarMeta(meta);
    const initials = getCreatorInitials(name);

    if (data?.avatarUrl) {
        const src = normalizeThumbnailUrl(data.avatarUrl);
        const style = `object-position:${data.focusX}% ${data.focusY}%`;
        return `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(name)}" class="${escapeAttribute(className)}" style="${style}" loading="lazy">`;
    }

    return `<div class="creator-media-placeholder">${escapeHtml(initials)}</div>`;
};

export const renderCreatorAvatarHtml = (name, meta, className = 'creator-avatar-img') => {
    const initials = getCreatorInitials(name);
    const data = normalizeCreatorAvatarMeta(meta);

    if (data?.avatarUrl) {
        const src = normalizeThumbnailUrl(data.avatarUrl);
        const style = `object-position:${data.focusX}% ${data.focusY}%`;
        return `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(name)}" class="${escapeAttribute(className)}" style="${style}" loading="lazy">`;
    }

    return `<span class="creator-avatar-initials">${escapeHtml(initials)}</span>`;
};

const renderCreatorPanel = (creatorValue, creatorAvatars = {}) => {
    const creators = parseCreators(creatorValue);
    if (creators.length === 0) return '';

    const items = creators.map(name => {
        const meta = creatorAvatars[getCreatorNameKey(name)] || null;
        return `
        <button type="button" class="card-creator-link" data-creator="${escapeAttribute(name)}" title="View ${escapeAttribute(name)} profile">
            <span class="card-creator-avatar">${renderCreatorAvatarHtml(name, meta, 'card-creator-avatar-img')}</span>
            <span class="card-creator-name">${escapeHtml(name)}</span>
        </button>
    `;
    }).join('');

    return `<div class="card-creator-panel">${items}</div>`;
};

const bindCreatorLinks = (root) => {
    root.querySelectorAll('.card-creator-link').forEach(button => {
        button.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            window.dispatchEvent(new CustomEvent('open-creator-page', {
                detail: button.dataset.creator,
            }));
        });
    });
};

export function createVideoCard(video, progress = null, options = {}) {
    const card = document.createElement('div');
    card.className = 'video-card';
    card.dataset.id = video.id;

    const isFavorite = options.isFavorite ?? VideoStorage.isWatchLater(video.id);
    const progressPercent = progress ? progress.percent : 0;
    const progressWidth = progress ? `${progress.percent}%` : '0%';
    const showContinueRemove = options.showContinueRemove === true;
    const thumbnailSrc = normalizeThumbnailUrl(video.thumbnailUrl);
    const displayDuration = formatDurationDisplay(video.duration);
    // Keep cards lightweight and static; video playback belongs to the watch player.
    const hasPreview = false;
    const previewMarkup = '';

    if (hasPreview) {
        card.classList.add('has-preview');
    }

    card.innerHTML = `
        <div class="thumbnail-container">
            <img src="${escapeAttribute(thumbnailSrc)}" alt="${escapeAttribute(video.title || 'Video thumbnail')}" class="thumbnail-img" loading="lazy">
            ${previewMarkup}
            <span class="duration-badge">${displayDuration}</span>
            ${video.isCustom ? `<span class="user-uploaded-badge">User Uploaded</span>` : ''}

            ${progress ? `
                <div class="card-progress-container">
                    <div class="card-progress-bar" style="width: ${progressWidth}"></div>
                    <span class="card-progress-text">${progressPercent}%</span>
                </div>
            ` : ''}

            <div class="card-overlay">
                <div class="overlay-btns">
                    <button class="btn-circle play-btn" title="Play Now">
                        <i class="fas fa-play"></i>
                    </button>
                    <button class="btn-circle secondary watch-later-btn ${isFavorite ? 'is-favorite' : ''}" title="${isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}">
                        <i class="fas ${isFavorite ? 'fa-check' : 'fa-plus'}"></i>
                    </button>
                    ${video.isCustom ? `
                        <button class="btn-circle secondary edit-video-btn" title="Edit Video">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-circle secondary delete-video-btn" title="Delete Video">
                            <i class="fas fa-trash"></i>
                        </button>
                    ` : ''}
                    ${showContinueRemove ? `
                        <button class="btn-circle secondary danger remove-continue-btn" title="Remove from Continue Watching">
                            <i class="fas fa-times"></i>
                        </button>
                    ` : ''}
                </div>
                <div class="overlay-meta">
                    ${video.category || 'Video'} • ${displayDuration}
                </div>
            </div>
        </div>
        <div class="card-info">
            ${renderCreatorPanel(video.creator, options.creatorAvatars || {})}
            <div class="card-title-row">
                <h3 class="card-title">${escapeHtml(video.title || 'Untitled')}</h3>
                <div class="card-menu-wrap">
                    <button type="button" class="card-menu-toggle" aria-label="Video options" aria-expanded="false" title="Video options"><i class="fas fa-ellipsis-h"></i></button>
                    <div class="card-action-menu" role="menu">
                        <button type="button" class="card-menu-item play-btn" role="menuitem"><i class="fas fa-play"></i> Play</button>
                        <button type="button" class="card-menu-item watch-later-btn ${isFavorite ? 'is-favorite' : ''}" role="menuitem"><i class="fas ${isFavorite ? 'fa-check' : 'fa-plus'}"></i> <span>${isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</span></button>
                        ${video.isCustom ? `
                            <button type="button" class="card-menu-item edit-video-btn" role="menuitem"><i class="fas fa-edit"></i> Edit video</button>
                            <button type="button" class="card-menu-item card-menu-item-danger delete-video-btn" role="menuitem"><i class="fas fa-trash"></i> Delete video</button>
                        ` : ''}
                        ${showContinueRemove ? `
                            <button type="button" class="card-menu-item card-menu-item-danger remove-continue-btn" role="menuitem"><i class="fas fa-times"></i> Remove from Continue Watching</button>
                        ` : ''}
                    </div>
                </div>
            </div>
            <div class="card-meta">
                <span class="card-meta-item"><i class="fas fa-eye"></i> ${video.views ?? 0}</span>
                ${video.category ? `<span class="card-meta-item card-meta-category">${escapeHtml(video.category)}</span>` : ''}
            </div>
        </div>
    `;

    const previewVideo = card.querySelector('.preview-video');
    const thumbnailImg = card.querySelector('.thumbnail-img');
    const watchLaterBtns = [...card.querySelectorAll('.watch-later-btn')];
    const playBtns = [...card.querySelectorAll('.play-btn')];
    const removeContinueBtns = [...card.querySelectorAll('.remove-continue-btn')];
    const menuToggle = card.querySelector('.card-menu-toggle');
    const menuWrap = card.querySelector('.card-menu-wrap');

    thumbnailImg?.addEventListener('error', () => {
        if (thumbnailImg.src !== FALLBACK_THUMBNAIL) {
            thumbnailImg.src = FALLBACK_THUMBNAIL;
        }
    }, { once: true });

    previewVideo?.addEventListener('error', () => {
        card.classList.remove('has-preview');
        previewVideo.remove();
    }, { once: true });

    if (video.isCustom) {
        const editBtns = [...card.querySelectorAll('.edit-video-btn')];
        const deleteBtns = [...card.querySelectorAll('.delete-video-btn')];

        editBtns.forEach(editBtn => editBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            window.dispatchEvent(
                new CustomEvent('open-upload-modal', {
                    detail: video
                })
            );
        }));

        deleteBtns.forEach(deleteBtn => deleteBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            window.dispatchEvent(
                new CustomEvent('show-delete-modal', {
                    detail: video
                })
            );
        }));
    }

    let previewTimeout;
    let previewSegmentTimer;
    let previewSegmentIndex = 0;

    const playPreviewSegment = () => {
        if (!previewVideo) return;

        const duration = Number(previewVideo.duration);
        if (Number.isFinite(duration) && duration > 20) {
            // Sample non-sequential moments, rather than playing the video from start to finish.
            const segmentStarts = [300, 150, 420, 60].map((seconds, index) => {
                const fallback = duration * [0.5, 0.25, 0.7, 0.1][index];
                return Math.min(seconds, Math.max(0, duration - 10), fallback);
            });
            previewVideo.currentTime = segmentStarts[previewSegmentIndex % segmentStarts.length];
            previewSegmentIndex += 1;
        }

        previewVideo.play().catch(() => {});
    };

    card.addEventListener('mouseenter', () => {
        if (!previewVideo) return;
        previewTimeout = setTimeout(() => {
            playPreviewSegment();
            previewSegmentTimer = setInterval(playPreviewSegment, 8000);
        }, 300);
    });

    card.addEventListener('mouseleave', () => {
        menuWrap?.classList.remove('is-open');
        if (!previewVideo) return;
        clearTimeout(previewTimeout);
        clearInterval(previewSegmentTimer);
        previewVideo.pause();
        previewVideo.currentTime = 0;
        previewSegmentIndex = 0;
    });

    menuToggle?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.querySelectorAll('.card-menu-wrap.is-open').forEach(menu => {
            if (menu !== menuWrap) menu.classList.remove('is-open');
        });
        const isOpen = menuWrap.classList.toggle('is-open');
        menuToggle.setAttribute('aria-expanded', String(isOpen));
    });

    watchLaterBtns.forEach(watchLaterBtn => watchLaterBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        window.dispatchEvent(
            new CustomEvent('toggle-favorite', {
                detail: {
                    video,
                    button: watchLaterBtn,
                    isFavorite: watchLaterBtn.classList.contains('is-favorite'),
                },
            })
        );
    }));

    playBtns.forEach(playBtn => playBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        window.dispatchEvent(
            new CustomEvent('open-video-modal', {
                detail: video
            })
        );
    }));

    removeContinueBtns.forEach(removeContinueBtn => removeContinueBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        window.dispatchEvent(
            new CustomEvent('remove-continue-watching', {
                detail: video
            })
        );
    }));

    bindCreatorLinks(card);

    card.querySelectorAll('.card-creator-avatar-img').forEach(img => {
        img.addEventListener('error', () => {
            const wrap = img.closest('.card-creator-avatar');
            if (!wrap) return;
            const name = img.alt || '?';
            wrap.innerHTML = `<span class="creator-avatar-initials">${escapeHtml(getCreatorInitials(name))}</span>`;
        }, { once: true });
    });

    card.addEventListener('click', (e) => {
        if (
            e.target.closest('.edit-video-btn') ||
            e.target.closest('.delete-video-btn') ||
            e.target.closest('.remove-continue-btn') ||
            e.target.closest('.watch-later-btn') ||
            e.target.closest('.play-btn') ||
            e.target.closest('.card-creator-link')
        ) {
            return;
        }

        window.dispatchEvent(
            new CustomEvent('open-video-modal', {
                detail: video
            })
        );
    });

    return card;
}

document.addEventListener('click', (e) => {
    if (e.target.closest('.card-menu-wrap')) return;
    document.querySelectorAll('.card-menu-wrap.is-open').forEach(menu => menu.classList.remove('is-open'));
});

export function createAddVideoCard() {
    const card = document.createElement('div');
    card.className = 'video-card add-video-card';
    card.innerHTML = `
        <div class="thumbnail-container add-video-container">
            <div class="add-video-content">
                <i class="fas fa-plus-circle"></i>
                <span>Add Video</span>
            </div>
        </div>
        <div class="card-info">
            <h3 class="card-title">Upload Your Content</h3>
            <div class="card-meta">Share with the world</div>
        </div>
    `;

    card.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('open-upload-modal'));
    });

    return card;
}

export function createSidebarVideoCard(video, progress = null, options = {}) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'watch-related-card';
    card.dataset.id = video.id;

    const thumbnailSrc = normalizeThumbnailUrl(video.thumbnailUrl);
    const progressWidth = progress ? `${progress.percent}%` : '0%';
    const displayDuration = formatDurationDisplay(video.duration);
    const creators = parseCreators(video.creator);
    const primaryCreator = creators[0] || 'Creator';
    const creatorMeta = options.creatorAvatars?.[getCreatorNameKey(primaryCreator)] || null;

    card.innerHTML = `
        <span class="watch-related-thumb">
            <img src="${escapeAttribute(thumbnailSrc)}" alt="${escapeAttribute(video.title || 'Video thumbnail')}" class="watch-related-img" loading="lazy">
            <span class="duration-badge">${displayDuration}</span>
            ${progress ? `<span class="watch-related-progress" style="width: ${progressWidth}"></span>` : ''}
        </span>
        <span class="watch-related-meta">
            <span class="watch-related-title">${escapeHtml(video.title || 'Untitled')}</span>
            <span class="watch-related-sub">
                <span class="watch-related-creator">${renderCreatorAvatarHtml(primaryCreator, creatorMeta, 'watch-related-creator-img')}${escapeHtml(primaryCreator)}</span>
                <span class="watch-related-dot">•</span>
                <span>${video.views ?? 0} views</span>
            </span>
            ${video.category ? `<span class="watch-related-category">${escapeHtml(video.category)}</span>` : ''}
        </span>
    `;

    card.querySelector('.watch-related-img')?.addEventListener('error', (e) => {
        if (e.currentTarget.src !== FALLBACK_THUMBNAIL) {
            e.currentTarget.src = FALLBACK_THUMBNAIL;
        }
    }, { once: true });

    card.querySelector('.watch-related-creator-img')?.addEventListener('error', () => {
        const wrap = card.querySelector('.watch-related-creator');
        if (!wrap) return;
        wrap.innerHTML = `<span class="watch-related-creator-fallback">${escapeHtml(getCreatorInitials(primaryCreator))}</span>${escapeHtml(primaryCreator)}`;
    }, { once: true });

    card.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('open-video-modal', { detail: video }));
    });

    return card;
}

export function createSidebarSkeletonCard() {
    const card = document.createElement('div');
    card.className = 'watch-related-card watch-related-card--skeleton';
    card.innerHTML = `
        <span class="watch-related-thumb skeleton-block"></span>
        <span class="watch-related-meta">
            <span class="skeleton-line"></span>
            <span class="skeleton-line short"></span>
        </span>
    `;
    return card;
}

export function createSkeletonCard() {
    const card = document.createElement('div');
    card.className = 'video-card skeleton-card';
    card.innerHTML = `
        <div class="skeleton-thumbnail"></div>
        <div class="skeleton-text">
            <div class="skeleton-line"></div>
            <div class="skeleton-line short"></div>
        </div>
    `;
    return card;
}
