import userService from '../services/userService.js';

export const syncHistory = async (req, res) => {
    try {
        const { videoId, timestamp, duration } = req.body;
        if (!videoId || timestamp === undefined || duration === undefined) {
            return res.status(400).json({ message: 'videoId, timestamp, and duration are required' });
        }
        const history = await userService.syncHistory(req.user.id, videoId, timestamp, duration);
        res.json(history);
    } catch (error) {
        console.error(`[SyncHistory Error] ${error.stack}`);
        res.status(400).json({ message: 'Failed to sync watch history' });
    }
};

export const getHistory = async (req, res) => {
    try {
        const history = await userService.getHistory(req.user.id);
        res.json(history);
    } catch (error) {
        console.error(`[GetHistory Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve watch history' });
    }
};

export const removeHistory = async (req, res) => {
    try {
        const { videoId } = req.body;
        if (!videoId) return res.status(400).json({ message: 'videoId is required' });
        await userService.removeHistory(req.user.id, videoId);
        res.json({ success: true });
    } catch (error) {
        console.error(`[RemoveHistory Error] ${error.stack}`);
        res.status(400).json({ message: 'Failed to remove watch history' });
    }
};

export const getContinueWatching = async (req, res) => {
    try {
        const history = await userService.getHistory(req.user.id);
        const videos = history
            .filter(item => item.video)
            .map(item => ({
                ...item.video,
                progress: {
                    timestamp: item.timestamp,
                    duration: item.duration,
                    percent: item.percent,
                },
            }));

        res.json(videos);
    } catch (error) {
        console.error(`[ContinueWatching Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve continue watching list' });
    }
};

export const addToWatchlist = async (req, res) => {
    try {
        const { videoId } = req.body;
        if (!videoId) return res.status(400).json({ message: 'videoId is required' });
        await userService.addToWatchlist(req.user.id, videoId);
        res.json({ success: true });
    } catch (error) {
        res.status(400).json({ message: 'Failed to add to watchlist' });
    }
};

export const removeFromWatchlist = async (req, res) => {
    try {
        const { videoId } = req.body;
        if (!videoId) return res.status(400).json({ message: 'videoId is required' });
        await userService.removeFromWatchlist(req.user.id, videoId);
        res.json({ success: true });
    } catch (error) {
        res.status(400).json({ message: 'Failed to remove from watchlist' });
    }
};

export const getWatchlist = async (req, res) => {
    try {
        const videos = await userService.getWatchlist(req.user.id);
        res.json(videos);
    } catch (error) {
        console.error(`[GetWatchlist Error] ${error.stack}`);
        res.status(500).json({ message: 'Failed to retrieve watchlist' });
    }
};
