import express from 'express';
import * as videoCtrl from '../controllers/videoController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', videoCtrl.getVideos);
router.get('/creators/avatars', videoCtrl.getCreatorAvatars);
router.get('/creators/all', videoCtrl.getAllCreators);
router.get('/creators', videoCtrl.getCreatorSuggestions);
router.get('/suggestions', videoCtrl.getSearchSuggestions);
router.get('/creator/:name', videoCtrl.getCreatorProfile);
router.get('/featured/random', videoCtrl.getFeaturedVideo);
router.post('/creator/:name/avatar/upload', protect, videoCtrl.getCreatorAvatarUploadUrl);
router.patch('/creator/:name/avatar', protect, videoCtrl.updateCreatorAvatar);
router.get('/thumbnail/:fileId', videoCtrl.proxyGoogleDriveThumbnail);
router.get('/drive-stream/:fileId', videoCtrl.streamGoogleDriveVideo);
router.get('/:id', videoCtrl.getVideo);
router.post('/:id/view', videoCtrl.incrementView);

router.post('/upload', protect, videoCtrl.getUploadUrl);
router.post('/save', protect, videoCtrl.saveVideo);
router.patch('/:id/duration', protect, videoCtrl.updateVideoDuration);
router.patch('/:id', protect, videoCtrl.updateVideo);
router.delete('/:id', protect, videoCtrl.deleteVideo);

export default router;
