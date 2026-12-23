import videoService from '../services/videoService.js';
import storageService from '../services/storageService.js';
// import { Agent } from 'undici';
import { Readable } from 'node:stream';

const GOOGLE_DRIVE_DOWNLOAD_URL = 'https://drive.google.com/uc?export=download&id=';
const GOOGLE_DRIVE_THUMBNAIL_URL = 'https://drive.google.com/thumbnail';

// Disable undici's default 5-minute body timeout — long Drive streams were crashing the server.
// const driveFetchAgent = new Agent({
//     bodyTimeout: 0,
//     headersTimeout: 60_000,
//     connectTimeout: 30_000,
// });

const driveFetch = (url, options = {}) => fetch(url, options);

const pipeWebBodyToResponse = (webBody, req, res, label = 'DriveProxy') => {
    if (!webBody) {
        res.end();
        return;
    }

    const stream = Readable.fromWeb(webBody);

    const destroyUpstream = () => {
        if (!stream.destroyed) stream.destroy();
    };

    const onClientAbort = () => {
        if (!res.writableFinished) destroyUpstream();
    };

    // A request's `close` event also fires after a normal GET request has been
    // fully received. Cancelling here cuts off browser Range requests before
    // the video can start. Only cancel the upstream stream if the response is
    // actually closed by the client.
    res.once('close', onClientAbort);

    stream.once('error', (error) => {
        console.error(`[${label}] upstream stream error:`, error.message);
        destroyUpstream();
        if (!res.headersSent) {
            res.status(502).json({ message: 'Upstream stream failed' });
            return;
        }
        if (!res.writableEnded) res.destroy();
    });

    res.once('error', (error) => {
        console.error(`[${label}] response stream error:`, error.message);
        destroyUpstream();
    });

    stream.once('close', () => {
        res.off('close', onClientAbort);
    });

    stream.pipe(res);
};

const getHeader = (headers, name) => headers.get(name);

const getConfirmToken = (html) => {
    const inputMatch = html.match(/name="confirm"\s+value="([^"]+)"/);
    if (inputMatch) return inputMatch[1];

    const queryMatch = html.match(/[?&]confirm=([0-9A-Za-z_-]+)/);
    if (queryMatch) return queryMatch[1];

    return null;
};

const decodeHtmlAttribute = (value) => value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

const getDriveDownloadFormUrl = (html) => {
    const formMatch = html.match(/<form[^>]+id="download-form"[^>]+action="([^"]+)"/i);
    if (!formMatch) return null;

    const action = decodeHtmlAttribute(formMatch[1]);
    const downloadUrl = new URL(action);
    const inputPattern = /<input\b[^>]*\bname="([^"]+)"[^>]*\bvalue="([^"]*)"[^>]*>/gi;
    let match;

    while ((match = inputPattern.exec(html)) !== null) {
        downloadUrl.searchParams.set(
            decodeHtmlAttribute(match[1]),
            decodeHtmlAttribute(match[2])
        );
    }

    return downloadUrl.toString();
};

const getCookieHeader = (headers) => {
    const setCookie = getHeader(headers, 'set-cookie');
    if (!setCookie) return '';

    return setCookie
        .split(/,(?=\s*[^;]+?=)/)
        .map(cookie => cookie.split(';')[0].trim())
        .filter(Boolean)
        .join('; ');
};

const normalizeCreators = (value) => {
    if (typeof value !== 'string') return value;
    return value
        .split(',')
        .map(name => name.trim())
        .filter(Boolean)
        .join(', ');
};

// Google Vids links expose their signed MP4 URLs in the public player page,
// rather than through Drive's normal download endpoint.
const getGoogleDocsVideoStreamUrl = (html) => {
    let decoded = html;

    // The player data is nested in escaped JavaScript strings. Unescape in a
    // few passes because the nesting level varies between Google responses.
    for (let i = 0; i < 6; i += 1) {
        decoded = decoded
            .replace(/\\\\/g, '\\')
            .replace(/\\x22/g, '"')
            .replace(/\\x3d/gi, '=')
            .replace(/\\x26/gi, '&')
            .replace(/\\u003d/gi, '=')
            .replace(/\\u0026/gi, '&')
            .replace(/\\\//g, '/');
    }

    const formats = [...decoded.matchAll(/"itag":(18|22)[^}]*?"url":"(https:[^"]+)/g)];
    const preferred = formats.find((match) => match[1] === '22') || formats[0];
    return preferred ? preferred[2] : null;
};

const getDrivePlayerStreamUrl = async (fileId) => {
    const infoUrl = new URL('https://drive.google.com/get_video_info');
    infoUrl.searchParams.set('docid', fileId);

    const response = await driveFetch(infoUrl, { redirect: 'follow' });
    if (!response.ok) return null;

    const params = new URLSearchParams(await response.text());
    const streamMap = params.get('fmt_stream_map') || '';
    const formats = streamMap
        .split(',')
        .map(entry => {
            const [itag, ...urlParts] = entry.split('|');
            return { itag, url: urlParts.join('|') };
        })
        .filter(format => format.url?.startsWith('https://'));

    return formats.find(format => format.itag === '22')?.url
        || formats.find(format => format.itag === '18')?.url
        || formats[0]?.url
        || null;
};

const normalizeDuration = (value) => {
    if (value === '' || value === null || value === undefined) return null;

    const numberValue = Number(value);
    if (!Number.isFinite(numberValue) || numberValue <= 0) return null;

    return Math.floor(numberValue);
};

export const getVideos = async (req, res) => {
    try {
        const result = await videoService.getAllVideos(req.query);
        res.json(result);
    } catch (error) {
        console.error(`[GetVideos Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve videos' });
    }
};

export const getCreatorSuggestions = async (req, res) => {
    try {
        const creators = await videoService.getCreatorSuggestions(req.query);
        res.json({ creators });
    } catch (error) {
        console.error(`[CreatorSuggestions Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve creator suggestions' });
    }
};

export const getAllCreators = async (req, res) => {
    try {
        const directory = await videoService.getAllCreators();
        res.json(directory);
    } catch (error) {
        console.error(`[GetAllCreators Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve creators' });
    }
};

export const getCreatorAvatars = async (req, res) => {
    try {
        const rawNames = req.query.names || '';
        const names = String(rawNames)
            .split(',')
            .map(name => name.trim())
            .filter(Boolean);

        const avatars = await videoService.getCreatorAvatarsByNames(names);
        res.json({ avatars });
    } catch (error) {
        console.error(`[CreatorAvatars Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve creator avatars' });
    }
};

export const getSearchSuggestions = async (req, res) => {
    try {
        const suggestions = await videoService.getSearchSuggestions(req.query);
        res.json({ suggestions });
    } catch (error) {
        console.error(`[SearchSuggestions Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve search suggestions' });
    }
};

export const getCreatorProfile = async (req, res) => {
    try {
        const profile = await videoService.getCreatorProfile({
            name: req.params.name,
        });
        res.json(profile);
    } catch (error) {
        res.status(404).json({ message: error.message });
    }
};

export const getCreatorAvatarUploadUrl = async (req, res) => {
    try {
        const creatorName = String(req.params.name || '').trim();
        if (!creatorName) {
            return res.status(400).json({ message: 'Creator name is required' });
        }

        const { fileName, contentType } = req.body;
        if (!fileName || !contentType) {
            return res.status(400).json({ message: 'File name and content type are required' });
        }

        const safeName = creatorName.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
        const key = `avatars/${safeName}/${Date.now()}-${fileName}`;
        const urls = await storageService.getPresignedUploadUrl(key, contentType);
        res.json(urls);
    } catch (error) {
        console.error(`[CreatorAvatarUploadUrl Error] ${error.stack}`);
        res.status(500).json({ message: error.message || 'Failed to generate avatar upload URL' });
    }
};

export const updateCreatorAvatar = async (req, res) => {
    try {
        const creatorName = String(req.params.name || '').trim();
        const { avatarUrl, focusX, focusY } = req.body;

        if (!avatarUrl) {
            return res.status(400).json({ message: 'Avatar URL is required' });
        }

        const profile = await videoService.upsertCreatorAvatar(
            creatorName,
            avatarUrl,
            req.user.id,
            { focusX, focusY }
        );
        res.json({
            name: profile.name,
            avatarUrl: profile.avatarUrl,
            focusX: profile.avatarFocusX,
            focusY: profile.avatarFocusY,
        });
    } catch (error) {
        const status = error.message.includes('Unauthorized') || error.message.includes('only update')
            ? 403
            : 400;
        res.status(status).json({ message: error.message });
    }
};

export const getVideo = async (req, res) => {
    try {
        const video = await videoService.getVideoById(req.params.id);
        res.json(video);
    } catch (error) {
        res.status(404).json({ message: error.message });
    }
};

export const getFeaturedVideo = async (req, res) => {
    try {
        const video = await videoService.getFeaturedVideo();
        if (!video) return res.status(404).json({ message: 'Video not found' });
        res.json(video);
    } catch (error) {
        res.status(500).json({ message: 'Failed to retrieve featured video' });
    }
};

export const getUploadUrl = async (req, res) => {
    try {
        const { fileName, contentType } = req.body;
        if (!fileName || !contentType) {
            return res.status(400).json({ message: 'File name and content type are required' });
        }
        const key = `uploads/${req.user.id}/${Date.now()}-${fileName}`;
        const urls = await storageService.getPresignedUploadUrl(key, contentType);
        res.json(urls);
    } catch (error) {
        console.error(`[UploadUrl Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to generate upload URL' });
    }
};

export const saveVideo = async (req, res) => {
    try {
        const { title, creator, category, thumbnailUrl, videoUrl, description } = req.body;
        const normalizedCreator = normalizeCreators(creator);
        if (!title || !normalizedCreator || !category || !thumbnailUrl || !videoUrl) {
            return res.status(400).json({ message: 'Title, creator, category, thumbnail and video URL are required' });
        }
        const video = await videoService.createVideo({
            ...req.body,
            creator: normalizedCreator,
            duration: normalizeDuration(req.body.duration),
        }, req.user.id);
        res.status(201).json(video);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const updateVideo = async (req, res) => {
    try {
        const { title, category, thumbnailUrl, videoUrl } = req.body;
        const normalizedCreator = normalizeCreators(req.body.creator);
        if (!title || !category || !thumbnailUrl || !videoUrl) {
             // Only enforce if they are actually being updated or required for integrity
        }
        const updateData = {
            ...req.body,
            creator: normalizedCreator,
        };

        if ('duration' in req.body) {
            updateData.duration = normalizeDuration(req.body.duration);
        }

        const video = await videoService.updateVideo(req.params.id, updateData, req.user.id);
        res.json(video);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const updateVideoDuration = async (req, res) => {
    try {
        const duration = normalizeDuration(req.body.duration);
        if (!duration) {
            return res.status(400).json({ message: 'Valid duration is required' });
        }

        const video = await videoService.updateMissingDuration(req.params.id, duration);
        res.json(video);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const deleteVideo = async (req, res) => {
    try {
        await videoService.deleteVideo(req.params.id, req.user.id);
        res.json({ success: true });
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const incrementView = async (req, res) => {
    try {
        const video = await videoService.incrementView(req.params.id);
        res.json({ success: true, views: video.views });
    } catch (error) {
        res.status(404).json({ message: 'Video not found' });
    }
};

export const proxyGoogleDriveThumbnail = async (req, res) => {
    try {
        const { fileId } = req.params;

        if (!/^[0-9A-Za-z_-]+$/.test(fileId)) {
            return res.status(400).json({ message: 'Invalid Google Drive file id' });
        }

        const thumbnailUrl = new URL(GOOGLE_DRIVE_THUMBNAIL_URL);
        thumbnailUrl.searchParams.set('id', fileId);
        thumbnailUrl.searchParams.set('sz', 'w1000');

        const upstream = await driveFetch(thumbnailUrl, { redirect: 'follow' });
        const contentType = getHeader(upstream.headers, 'content-type') || '';

        if (!upstream.ok || !contentType.startsWith('image/')) {
            return res.status(404).json({ message: 'Thumbnail not available' });
        }

        res.status(200);
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');

        const contentLength = getHeader(upstream.headers, 'content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);

        if (!upstream.body) return res.end();

        pipeWebBodyToResponse(upstream.body, req, res, 'DriveThumbnail');
    } catch (error) {
        console.error(`[DriveThumbnail Error] ${error.stack}`);
        if (!res.headersSent) {
            res.status(500).json({ message: 'Failed to load thumbnail' });
        }
    }
};

export const streamGoogleDriveVideo = async (req, res) => {
    try {
        const { fileId } = req.params;

        if (!/^[0-9A-Za-z_-]+$/.test(fileId)) {
            return res.status(400).json({ message: 'Invalid Google Drive file id' });
        }

        const range = req.headers.range;
        const baseUrl = `${GOOGLE_DRIVE_DOWNLOAD_URL}${encodeURIComponent(fileId)}`;
        const requestHeaders = range ? { Range: range } : {};
        let upstream;

        if (req.query.source === 'docs') {
            const docsPageUrl = `https://docs.google.com/videos/d/${encodeURIComponent(fileId)}/play?usp=sharing`;
            const docsPage = await driveFetch(docsPageUrl, { redirect: 'follow' });
            const streamUrl = docsPage.ok ? getGoogleDocsVideoStreamUrl(await docsPage.text()) : null;

            if (!streamUrl) {
                return res.status(502).json({ message: 'Google Docs did not provide a playable stream' });
            }

            upstream = await driveFetch(streamUrl, { headers: requestHeaders, redirect: 'follow' });
        } else {
            upstream = await driveFetch(baseUrl, { headers: requestHeaders, redirect: 'follow' });
            const contentType = getHeader(upstream.headers, 'content-type') || '';

            if (contentType.includes('text/html')) {
                const html = await upstream.text();
                const downloadFormUrl = getDriveDownloadFormUrl(html);
                const confirmToken = getConfirmToken(html);

                const cookie = getCookieHeader(upstream.headers);
                const confirmedHeaders = { ...requestHeaders };
                if (cookie) confirmedHeaders.Cookie = cookie;

                if (downloadFormUrl || confirmToken) {
                    const confirmedUrl = downloadFormUrl || `${baseUrl}&confirm=${encodeURIComponent(confirmToken)}`;
                    upstream = await driveFetch(confirmedUrl, {
                        headers: confirmedHeaders,
                        redirect: 'follow',
                    });
                }

                // Download-restricted public files return the Drive viewer HTML.
                // Resolve its signed MP4 URL so the native player can still stream.
                const retryType = getHeader(upstream.headers, 'content-type') || '';
                if (retryType.includes('text/html')) {
                    const playerUrl = await getDrivePlayerStreamUrl(fileId);
                    if (!playerUrl) {
                        return res.status(502).json({ message: 'Google Drive did not provide a playable stream' });
                    }
                    upstream = await driveFetch(playerUrl, { headers: requestHeaders, redirect: 'follow' });
                }
            }
        }

        const resolvedContentType = getHeader(upstream.headers, 'content-type') || '';
        if (resolvedContentType.includes('text/html')) {
            return res.status(502).json({ message: 'Google Drive returned an HTML page instead of a video stream' });
        }

        if (!upstream.ok && upstream.status !== 206) {
            return res.status(upstream.status).json({ message: 'Failed to stream Google Drive video' });
        }

        const passthroughHeaders = [
            'content-length',
            'content-range',
            'accept-ranges',
            'cache-control',
            'last-modified',
            'etag'
        ];

        passthroughHeaders.forEach((header) => {
            const value = getHeader(upstream.headers, header);
            if (value) res.setHeader(header, value);
        });

        res.status(upstream.status === 206 ? 206 : 200);
        res.setHeader('Content-Type', getHeader(upstream.headers, 'content-type') || 'video/mp4');
        res.setHeader('Accept-Ranges', getHeader(upstream.headers, 'accept-ranges') || 'bytes');

        if (!upstream.body) {
            return res.end();
        }

        pipeWebBodyToResponse(upstream.body, req, res, 'DriveStream');
    } catch (error) {
        console.error(`[DriveStream Error] ${error.stack}`);
        if (!res.headersSent) {
            res.status(500).json({ message: 'Failed to stream Google Drive video' });
        }
    }
};
