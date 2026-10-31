import { videoService } from './services/videoService.js';
import { authService } from './services/authService.js';
import { userService } from './services/userService.js';
import { createVideoCard, createSkeletonCard, createSidebarVideoCard, createSidebarSkeletonCard, createAddVideoCard, normalizeThumbnailUrl, parseCreators, getCreatorInitials, getCreatorNameKey, renderCreatorAvatarHtml, renderCreatorMediaHtml } from './components/videoCard.js';
import { VideoStorage, CustomVideoStorage } from './utils/storage.js';
import { formatDuration, getVideoDurationSeconds } from './utils/videoMetadata.js';
import { showToast } from './utils/toast.js';

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

class StreamX {
    constructor() {
        this.videos = [];
        this.filteredVideos = [];
        this.currentPage = 1;
        this.itemsPerPage = 12;
        this.totalPages = 1;
        this.totalVideos = 0;
        this.isPageLoading = false;
        this.currentCategory = 'All';
        this.searchQuery = '';
        this.videoSortMode = 'recent';
        this.creatorSortMode = 'recent';
        this.currentView = 'explore'; // explore | favorites | creator | watch | stars | continue
        this.activeWatchVideo = null;
        this.watchBackFallbackTimer = null;
        this.historySyncUnavailable = false;
        this.allCreators = [];
        this.starsLetterFilter = 'All';
        this.starsCurrentPage = 1;
        this.starsItemsPerPage = 24;
        this.starsTotalPages = 1;
        this.starsFilteredCreators = [];
        this.creatorVideoCounts = {};
        this.creatorVideoStats = {};
        this.starsSearchQuery = '';
        this.starsSortMode = 'trending';
        this.progressInterval = null;
        this.playerProgressIntervals = new Map();
        this.multiWatchCount = 1;
        this.multiWatchVideos = [];
        this.multiWatchTargetCount = 2;
        this.multiWatchSelection = new Map();
        this.multiWatchCatalog = [];
        this.multiWatchPickerRequestId = 0;
        this.multiWatchFocusedVideoId = null;
        this.multiWatchFocusMuteState = null;
        this.viewCountedVideoIds = new Set();
        this.pendingDeleteVideo = null;
        this.user = null;
        this.favoriteIds = new Set();
        this.creatorNames = [];
        this.creatorSuggestions = [];
        this.creatorSuggestionIndex = -1;
        this.creatorSuggestionTimer = null;
        this.durationDetectionTimer = null;
        this.detectedDurationSource = '';
        this.detectedDurationValue = '';
        this.durationBackfillIds = new Set();
        this.hasQueuedGlobalDurationBackfill = false;
        this.searchSuggestions = [];
        this.searchSuggestionIndex = -1;
        this.searchSuggestionTimer = null;
        this.currentCreatorProfile = null;
        // Identifies the most recent creator-profile load. This prevents an
        // older in-flight request from replacing the playlist after an upload
        // or a quick creator navigation.
        this.creatorProfileRequestId = 0;
        this.continueWatchingVideos = [];
        this.continueVisibleCount = 5;
        this.avatarPanelSelectedFile = null;
        this.avatarPanelObjectUrl = null;
        this.creatorAvatarCache = {};
        this.avatarFocusX = 50;
        this.avatarFocusY = 50;

        this.initElements();
        this.initEventListeners();
        this.initialize();
    }

    async initialize() {
        try {
            await this.restoreSession();
            this.handleAuthRouting();

            if (!this.user) {
                return;
            }

            this.restoreBrowseStateFromUrl();
            await this.loadInitialData();
            await this.setupHero();
            await this.loadCreatorDirectoryForRoute();
            const videoFromUrl = this.getVideoFromLocation();
            const creatorFromUrl = this.getCreatorFromLocation();
            const starsLetter = this.getStarsFromHash();
            const isContinueWatchingRoute = this.isContinueWatchingRoute();
            if (videoFromUrl) {
                await this.openWatchPageById(videoFromUrl, { updateUrl: false });
            } else if (creatorFromUrl) {
                await this.openCreatorPage(creatorFromUrl, { updateUrl: false });
            } else if (isContinueWatchingRoute) {
                await this.openContinueWatchingPage({ updateUrl: false });
            } else if (starsLetter !== null) {
                await this.openStarsPage({ letter: starsLetter, updateUrl: false });
            } else {
                this.prepareCreatorAvatarsAndRender();
            }
        } catch (error) {
            showToast('Failed to initialize app', 'error');
            console.error('Initialization error:', error);
        }
    }

    isRegisterRoute() {
        const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
        return path === '/register';
    }

    handleAuthRouting() {
        if (this.user) {
            this.showAppShell();
            return;
        }

        document.body.classList.add('auth-locked');

        if (this.isRegisterRoute()) {
            this.showRegisterPage();
        } else {
            this.showLoginHome();
        }
    }

    showAppShell() {
        document.body.classList.remove('auth-locked');
        this.loginHome?.classList.add('hidden');
        this.registerPage?.classList.add('hidden');
        this.appShell?.classList.remove('hidden');
    }

    showLoginHome() {
        document.body.classList.add('auth-locked');
        this.appShell?.classList.add('hidden');
        this.registerPage?.classList.add('hidden');
        this.loginHome?.classList.remove('hidden');
    }

    showRegisterPage() {
        document.body.classList.add('auth-locked');
        this.appShell?.classList.add('hidden');
        this.loginHome?.classList.add('hidden');
        this.registerPage?.classList.remove('hidden');
    }

    async enterAppAfterAuth() {
        this.showAppShell();
        if (window.location.pathname.toLowerCase() === '/register') {
            window.history.replaceState(null, '', '/');
        }
        await this.loadInitialData();
        await this.setupHero();
        await this.loadCreatorDirectoryForRoute();
        const videoFromUrl = this.getVideoFromLocation();
        const creatorFromUrl = this.getCreatorFromLocation();
        const starsLetter = this.getStarsFromHash();
        const isContinueWatchingRoute = this.isContinueWatchingRoute();
        if (videoFromUrl) {
            await this.openWatchPageById(videoFromUrl, { updateUrl: false });
        } else if (creatorFromUrl) {
            await this.openCreatorPage(creatorFromUrl, { updateUrl: false });
        } else if (isContinueWatchingRoute) {
            await this.openContinueWatchingPage({ updateUrl: false });
        } else if (starsLetter !== null) {
            await this.openStarsPage({ letter: starsLetter, updateUrl: false });
        } else {
            this.prepareCreatorAvatarsAndRender();
        }
    }

    async restoreSession() {
        const token = authService.getToken();
        if (token) {
            try {
                const profile = await authService.getProfile();
                this.user = profile;
            } catch (error) {
                console.error('Session restoration failed:', error);
                authService.logout();
            }
        }
        this.updateAuthUI();
    }

    async loadInitialData() {
        this.videoGrid.innerHTML = '';
        for (let i = 0; i < this.itemsPerPage; i++) {
            this.videoGrid.appendChild(createSkeletonCard());
        }

        const [videoResult, watchlist] = await Promise.all([
            videoService.fetchVideos(this.currentCategory, this.searchQuery, this.currentPage, this.itemsPerPage, this.videoSortMode),
            this.user ? userService.getWatchlist().catch(() => []) : []
        ]);

        this.videos = videoResult.videos || [];
        this.filteredVideos = videoResult.videos || [];
        this.totalPages = videoResult.pages || 1;
        this.totalVideos = videoResult.total || this.videos.length;
        this.favoriteIds = new Set(
            watchlist
                .map(item => item?.id || item?.videoId)
                .filter(Boolean)
        );
    }

    initElements() {
        this.appShell = document.getElementById('app-shell');
        this.loginHome = document.getElementById('login-home');
        this.registerPage = document.getElementById('register-page');
        this.homeLoginForm = document.getElementById('home-login-form');
        this.homeRegisterForm = document.getElementById('home-register-form');

        this.videoGrid = document.getElementById('video-grid');
        this.continueWatchingSection = document.getElementById('continue-watching-section');
        this.continueAllBtn = document.getElementById('continue-all-btn');
        this.continueWatchingPageSection = document.getElementById('continue-watching-page-section');
        this.continueWatchingPageGrid = document.getElementById('continue-watching-page-grid');
        this.continueWatchingPageEmpty = document.getElementById('continue-watching-page-empty');
        this.continueWatchingBackBtn = document.getElementById('continue-watching-back-btn');
        this.continueAllModal = document.getElementById('continue-all-modal');
        this.continueAllGrid = document.getElementById('continue-all-grid');
        this.creatorProfileSection = document.getElementById('creator-profile-section');
        this.filtersNavigation = document.querySelector('.filters-navigation');
        this.watchPageSection = document.getElementById('watch-page-section');
        this.watchBackBtn = document.getElementById('watch-back-btn');
        this.playerContainer = document.getElementById('watch-player-container');
        this.multiWatchOpenBtn = document.getElementById('multi-watch-open-btn');
        this.multiWatchModal = document.getElementById('multi-watch-modal');
        this.multiWatchCloseBtn = document.getElementById('multi-watch-close-btn');
        this.multiWatchCancelBtn = document.getElementById('multi-watch-cancel-btn');
        this.multiWatchCountSelect = document.getElementById('multi-watch-count-select');
        this.multiWatchFilterInput = document.getElementById('multi-watch-filter-input');
        this.multiWatchSelectionStatus = document.getElementById('multi-watch-selection-status');
        this.multiWatchPickerGrid = document.getElementById('multi-watch-picker-grid');
        this.multiWatchStartBtn = document.getElementById('multi-watch-start-btn');
        this.watchCreatorStrip = document.getElementById('watch-creator-strip');
        this.watchDescription = document.getElementById('watch-description');
        this.watchDescriptionToggle = document.getElementById('watch-description-toggle');
        this.relatedGrid = document.getElementById('watch-related-grid');
        this.mainVideosSection = document.getElementById('main-videos-section');
        this.searchInput = document.getElementById('search-input');
        this.searchSuggestionsEl = document.getElementById('search-suggestions');
        this.categoryFilters = document.getElementById('category-filters');
        this.videoSortControls = document.getElementById('video-sort-controls');
        this.modal = document.getElementById('video-modal');
        this.modalOverlay = this.modal?.querySelector('.modal-overlay');
        this.modalClose = this.modal?.querySelector('.modal-close');
        this.paginationControls = document.getElementById('pagination-controls');
        this.pageJumpModal = document.getElementById('page-jump-modal');
        this.pageJumpDialogForm = document.getElementById('page-jump-dialog-form');
        this.pageJumpDialogInput = document.getElementById('page-jump-dialog-input');
        this.pageJumpHelp = document.getElementById('page-jump-help');

        this.heroSection = document.getElementById('hero-section');
        this.heroTitle = document.getElementById('hero-title');
        this.heroDesc = document.getElementById('hero-description');
        this.heroPlayBtn = document.getElementById('hero-play-btn');
        this.heroWLBtn = document.getElementById('hero-watch-later-btn');
        this.logo = document.querySelector('#app-shell .logo');
        this.heroStarsBtn = document.getElementById('nav-stars-btn');
        this.starsPageSection = document.getElementById('stars-page-section');
        this.starsBackBtn = document.getElementById('stars-back-btn');
        this.starsLetterFilterEl = document.getElementById('stars-letter-filter');
        this.starsAlphabetBar = document.getElementById('stars-alphabet-bar');
        this.starsCountLabel = document.getElementById('stars-count-label');
        this.starsCreatorList = document.getElementById('stars-creator-list');
        this.starsPaginationControls = document.getElementById('stars-pagination-controls');

        this.navExplore = document.getElementById('nav-explore');
        this.navFavorites = document.getElementById('nav-favorites');
        this.navUpload = document.getElementById('nav-upload');
        this.watchHeaderBackBtn = document.getElementById('watch-header-back-btn');
        this.userAuthContainer = document.getElementById('user-auth-container');
        this.hamburgerMenu = document.getElementById('hamburger-menu');
        this.headerNav = document.getElementById('header-nav');
        this.mobileNavBackdrop = document.getElementById('mobile-nav-backdrop');

        // Auth Modals
        this.loginModal = document.getElementById('login-modal');
        this.registerModal = document.getElementById('register-modal');
        this.loginForm = document.getElementById('login-form');
        this.registerForm = document.getElementById('register-form');

        // Upload Modal Elements
        this.uploadModal = document.getElementById('upload-modal');
        this.uploadForm = document.getElementById('upload-form');
        this.uploadId = document.getElementById('upload-id');
        this.uploadTitle = document.getElementById('upload-title');
        this.uploadCreator = document.getElementById('upload-creator');
        this.uploadCreatorInput = document.getElementById('upload-creator-input');
        this.uploadCreatorTags = document.getElementById('upload-creator-tags');
        this.uploadCreatorField = document.getElementById('upload-creator-field');
        this.creatorSuggestionsEl = document.getElementById('creator-suggestions');
        this.uploadCategory = document.getElementById('upload-category');
        this.uploadThumbnail = document.getElementById('upload-thumbnail');
        this.uploadUrl = document.getElementById('upload-url');
        this.uploadDuration = document.getElementById('upload-duration');
        this.uploadDescription = document.getElementById('upload-description');
        this.cancelUploadBtn = document.getElementById('cancel-upload');

        this.creatorAvatarInput = document.getElementById('creator-avatar-input');
        this.avatarUploadModal = document.getElementById('avatar-upload-modal');
        this.avatarPreview = document.getElementById('avatar-preview');
        this.avatarPreviewFrame = document.getElementById('avatar-preview-frame');
        this.avatarFocusMarker = document.getElementById('avatar-focus-marker');
        this.avatarCirclePreview = document.getElementById('avatar-circle-preview');
        this.avatarPanelFileInput = document.getElementById('avatar-panel-file');
        this.avatarUrlInput = document.getElementById('avatar-url-input');
        this.avatarDropzone = document.getElementById('avatar-dropzone');
        this.modalCreatorPanel = document.getElementById('modal-creator-panel');
        this.creatorPhotoModal = document.getElementById('creator-photo-modal');
        this.creatorPhotoModalMedia = document.getElementById('creator-photo-modal-media');
        this.creatorPhotoModalBackdrop = document.getElementById('creator-photo-modal-backdrop');
        this.creatorPhotoModalImage = document.getElementById('creator-photo-modal-image');
        this.creatorPhotoModalTitle = document.getElementById('creator-photo-modal-title');
        this.creatorPhotoModalClose = document.getElementById('creator-photo-modal-close');
        this.creatorPhotoModalProfileBtn = document.getElementById('creator-photo-modal-profile-btn');

        this.deleteModal = document.getElementById('delete-modal');
        this.confirmDeleteBtn = document.getElementById('confirm-delete');
        this.cancelDeleteBtn = document.getElementById('cancel-delete');

        if (this.starsLetterFilterEl) {
            'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(letter => {
                const option = document.createElement('option');
                option.value = letter;
                option.textContent = letter;
                this.starsLetterFilterEl.appendChild(option);
            });
        }
    }

    initEventListeners() {
        this.homeLoginForm?.addEventListener('submit', (e) => this.handleHomeLoginSubmit(e));
        this.homeRegisterForm?.addEventListener('submit', (e) => this.handleHomeRegisterSubmit(e));

        window.addEventListener('popstate', () => {
            if (this.watchBackFallbackTimer) {
                window.clearTimeout(this.watchBackFallbackTimer);
                this.watchBackFallbackTimer = null;
            }

            if (!this.user) {
                this.handleAuthRouting();
                return;
            }

            const videoId = this.getVideoFromLocation();
            const creatorName = this.getCreatorFromLocation();
            const starsLetter = this.getStarsFromHash();
            const isContinueWatchingRoute = this.isContinueWatchingRoute();
            if (videoId) {
                this.openWatchPageById(videoId, { updateUrl: false });
            } else if (creatorName) {
                this.openCreatorPage(creatorName, { updateUrl: false });
            } else if (isContinueWatchingRoute) {
                this.openContinueWatchingPage({ updateUrl: false });
            } else if (starsLetter !== null) {
                this.openStarsPage({ letter: starsLetter, updateUrl: false });
            } else if (this.currentView === 'watch') {
                this.closeWatchPage({ restoreBrowse: true });
            } else if (this.currentView === 'stars') {
                this.closeStarsPage({ restoreBrowse: true });
            } else if (this.currentView === 'creator') {
                this.restoreBrowseViewFromHistory();
            } else {
                this.restoreBrowseViewFromHistory();
            }
        });

        this.continueAllBtn?.addEventListener('click', () => this.openContinueWatchingPage());
        this.continueWatchingBackBtn?.addEventListener('click', () => this.goHome({ replace: true }));
        this.continueAllModal?.querySelector('.modal-overlay')?.addEventListener('click', () => this.closeContinueAllModal());
        this.continueAllModal?.querySelector('.modal-close')?.addEventListener('click', () => this.closeContinueAllModal());

        this.heroStarsBtn?.addEventListener('click', () => this.openStarsPage());
        this.starsBackBtn?.addEventListener('click', () => this.closeStarsPage());
        this.starsLetterFilterEl?.addEventListener('change', () => {
            this.setStarsLetterFilter(this.starsLetterFilterEl.value);
        });
        this.starsAlphabetBar?.addEventListener('click', (e) => {
            const button = e.target.closest('.stars-alpha-btn');
            if (!button) return;
            this.setStarsLetterFilter(button.dataset.letter);
        });
        this.starsCreatorList?.addEventListener('input', (e) => {
            if (!e.target.matches('#stars-search-input')) return;
            this.starsSearchQuery = e.target.value.trim().toLowerCase();
            this.starsCurrentPage = 1;
            this.renderStarsCreatorList(this.applyStarsFilters());
            const searchInput = this.starsCreatorList.querySelector('#stars-search-input');
            searchInput?.focus();
            searchInput?.setSelectionRange(searchInput.value.length, searchInput.value.length);
        });
        this.starsCreatorList?.addEventListener('click', (e) => {
            const chip = e.target.closest('[data-stars-mode]');
            if (chip) {
                this.setStarsSortMode(chip.dataset.starsMode);
                return;
            }

            const photoPreview = e.target.closest('[data-photo-preview]');
            if (photoPreview) {
                e.preventDefault();
                e.stopPropagation();
                this.openCreatorPhotoPreview(
                    photoPreview.dataset.photoUrl,
                    photoPreview.dataset.creator,
                    photoPreview,
                    photoPreview.dataset.photoShape,
                    photoPreview.dataset.photoPosition
                );
                return;
            }

            const creatorButton = e.target.closest('[data-creator]');
            if (!creatorButton) return;
            e.preventDefault();
            this.openCreatorPage(creatorButton.dataset.creator);
        });
        this.starsPaginationControls?.addEventListener('click', (e) => {
            const button = e.target.closest('[data-stars-page]');
            if (!button || button.disabled) return;
            this.loadStarsPage(Number(button.dataset.starsPage));
        });

        document.getElementById('avatar-panel-close')?.addEventListener('click', () => this.closeAvatarPanel());
        document.getElementById('avatar-panel-cancel')?.addEventListener('click', () => this.closeAvatarPanel());
        document.getElementById('avatar-panel-save')?.addEventListener('click', () => this.saveAvatarFromPanel());
        this.avatarUploadModal?.querySelector('.modal-overlay')?.addEventListener('click', () => this.closeAvatarPanel());
        this.creatorPhotoModal?.querySelector('.modal-overlay')?.addEventListener('click', () => this.closeCreatorPhotoPreview());
        this.creatorPhotoModalClose?.addEventListener('click', () => this.closeCreatorPhotoPreview());
        this.creatorPhotoModalTitle?.addEventListener('click', () => {
            const creatorName = this.creatorPhotoModalTitle.dataset.creator;
            if (!creatorName) return;
            this.closeCreatorPhotoPreview();
            void this.openCreatorPage(creatorName);
        });
        this.creatorPhotoModalProfileBtn?.addEventListener('click', () => {
            const creatorName = this.creatorPhotoModalProfileBtn.dataset.creator;
            if (!creatorName) return;
            this.closeCreatorPhotoPreview();
            void this.openCreatorPage(creatorName);
        });

        this.avatarUploadModal?.querySelectorAll('.avatar-tab').forEach(tab => {
            tab.addEventListener('click', () => this.switchAvatarTab(tab.dataset.tab));
        });

        this.avatarPanelFileInput?.addEventListener('change', (e) => {
            this.setAvatarPanelFile(e.target.files?.[0] || null);
        });

        this.avatarUrlInput?.addEventListener('input', () => {
            this.updateAvatarPreviewFromUrl(this.avatarUrlInput.value.trim());
        });

        this.avatarDropzone?.addEventListener('dragover', (e) => {
            e.preventDefault();
            this.avatarDropzone.classList.add('dragover');
        });

        this.avatarDropzone?.addEventListener('dragleave', () => {
            this.avatarDropzone.classList.remove('dragover');
        });

        this.avatarDropzone?.addEventListener('drop', (e) => {
            e.preventDefault();
            this.avatarDropzone.classList.remove('dragover');
            const file = e.dataTransfer?.files?.[0];
            if (file) this.setAvatarPanelFile(file);
        });

        this.avatarPreviewFrame?.addEventListener('click', (e) => this.setAvatarFocusFromEvent(e));

        this.searchInput.addEventListener('input', () => {
            this.queueSearchSuggestions();
        });
        this.searchInput.addEventListener('keydown', (e) => this.handleSearchInputKeydown(e));
        this.searchInput.addEventListener('blur', () => {
            setTimeout(() => this.hideSearchSuggestions(), 120);
        });
        this.searchSuggestionsEl?.addEventListener('mousedown', (e) => {
            const option = e.target.closest('.search-suggestion-item, .search-creator-card');
            if (!option) return;
            e.preventDefault();
            this.selectSearchSuggestion({
                type: option.dataset.type,
                value: option.dataset.value,
            });
        });

        this.categoryFilters.addEventListener('click', async (e) => {
            const btn = e.target.closest('.filter-btn');
            if (!btn) return;
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            this.currentCategory = btn.dataset.category;
            await this.applyFilters();
        });

        this.videoSortControls?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-video-sort]');
            if (!btn) return;
            await this.setVideoSortMode(btn.dataset.videoSort);
        });

        this.navExplore.addEventListener('click', () => {
            void this.goHome({ replace: true });
        });

        this.logo?.addEventListener('click', () => {
            void this.goHome({ replace: true });
        });

        this.navFavorites.addEventListener('click', () => {
            this.closeMobileNav();
            this.closeWatchPage({ restoreBrowse: true });
            this.closeStarsPage({ restoreBrowse: true });
            this.currentView = 'favorites';
            this.currentCreatorProfile = null;
            history.replaceState(null, '', this.buildBrowseUrl());
            this.updateNavActive();
            this.updatePageChrome();
            this.render();
        });

        this.navUpload.addEventListener('click', () => {
            if (!this.user) {
                this.openLoginModal();
            } else {
                this.openUploadModal();
            }
            this.closeMobileNav();
        });

        this.hamburgerMenu.addEventListener('click', () => this.toggleMobileNav());
        this.mobileNavBackdrop.addEventListener('click', () => this.closeMobileNav());
        window.addEventListener('resize', () => {
            if (window.innerWidth > 767) this.closeMobileNav();
            if (this.continueWatchingVideos.length > 0) {
                this.renderContinueWatching();
            }
        });
        window.addEventListener('hashchange', () => {
            const videoId = this.getVideoFromLocation();
            const creatorName = this.getCreatorFromLocation();
            const starsLetter = this.getStarsFromHash();
            const isContinueWatchingRoute = this.isContinueWatchingRoute();
            if (videoId) {
                this.openWatchPageById(videoId, { updateUrl: false });
            } else if (creatorName) {
                this.openCreatorPage(creatorName, { updateUrl: false });
            } else if (isContinueWatchingRoute) {
                this.openContinueWatchingPage({ updateUrl: false });
            } else if (starsLetter !== null) {
                this.openStarsPage({ letter: starsLetter, updateUrl: false });
            } else if (this.currentView === 'watch') {
                this.closeWatchPage({ restoreBrowse: true });
            } else if (this.currentView === 'stars') {
                this.closeStarsPage({ restoreBrowse: true });
            } else if (this.currentView === 'creator') {
                this.restoreBrowseViewFromHistory();
            }
        });

        // Auth Modal Listeners
        this.loginModal.querySelector('.modal-close').addEventListener('click', () => this.closeAuthModal());
        this.loginModal.querySelector('.modal-overlay').addEventListener('click', () => this.closeAuthModal());
        document.getElementById('cancel-login').addEventListener('click', () => this.closeAuthModal());
        this.loginForm.addEventListener('submit', (e) => this.handleLoginSubmit(e));
        document.getElementById('switch-to-register')?.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = '/register';
        });

        this.registerModal.querySelector('.modal-close').addEventListener('click', () => this.closeAuthModal());
        this.registerModal.querySelector('.modal-overlay').addEventListener('click', () => this.closeAuthModal());
        document.getElementById('cancel-register').addEventListener('click', () => this.closeAuthModal());
        this.registerForm.addEventListener('submit', (e) => this.handleRegisterSubmit(e));
        document.getElementById('switch-to-login').addEventListener('click', (e) => {
            e.preventDefault();
            this.openLoginModal();
        });

        this.userAuthContainer.addEventListener('click', (e) => {
            const target = e.target;
            if (target.id === 'auth-logout-btn') this.handleLogout();
        });

        this.modalClose?.addEventListener('click', () => this.closeModal());
        this.modalOverlay?.addEventListener('click', () => this.closeModal());
        window.addEventListener('keydown', (e) => {
            // Offer a quick way to open the upload form from anywhere in the app.
            if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'u') {
                e.preventDefault();
                if (!this.user) {
                    this.openLoginModal();
                } else {
                    this.openUploadModal();
                }
                return;
            }

            if (e.key === 'Tab' && !this.uploadModal.classList.contains('hidden')) {
                this.trapUploadModalFocus(e);
                return;
            }

            if (e.key !== 'Escape') return;

            // Escape should leave video fullscreen first, never close the watch page.
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                e.preventDefault();
                if (document.exitFullscreen) {
                    void document.exitFullscreen();
                } else if (document.webkitExitFullscreen) {
                    document.webkitExitFullscreen();
                }
                return;
            }

            if (this.currentView === 'watch') {
                if (!this.multiWatchModal?.classList.contains('hidden')) {
                    this.closeMultiWatchPicker();
                    return;
                }
                // Esc must not navigate away from the video page.
                return;
            } else if (this.currentView === 'stars') {
                this.closeStarsPage();
            } else {
                this.closeModal();
            }
            this.closeAuthModal();
            this.closeMobileNav();
            this.closeAvatarPanel();
            this.closeContinueAllModal();
            this.closeMultiWatchPicker();
            this.closeCreatorPhotoPreview();

            if (this.deleteModal) {
                this.deleteModal.classList.add('hidden');
                this.pendingDeleteVideo = null;
            }
        });

        window.addEventListener('open-video-modal', (e) => {
            this.openModal(e.detail);
        });

        this.paginationControls?.addEventListener('click', (e) => {
            const ellipsis = e.target.closest('.page-ellipsis');
            if (ellipsis) {
                this.openPageJumpDialog();
                return;
            }

            const btn = e.target.closest('[data-page]');
            if (!btn || btn.disabled) return;
            this.loadPage(Number(btn.dataset.page));
        });
        document.getElementById('page-jump-close')?.addEventListener('click', () => this.closePageJumpDialog());
        this.pageJumpModal?.querySelector('.page-jump-modal-backdrop')?.addEventListener('click', () => this.closePageJumpDialog());
        this.pageJumpDialogForm?.addEventListener('submit', (e) => this.submitPageJumpDialog(e));
        this.pageJumpDialogInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.closePageJumpDialog();
        });

        // Upload Modal Listeners
        this.uploadModal.querySelector('.modal-close').addEventListener('click', () => this.closeUploadModal());
        this.uploadModal.querySelector('.modal-overlay').addEventListener('click', () => this.closeUploadModal());
        this.cancelUploadBtn.addEventListener('click', () => this.closeUploadModal());
        this.uploadForm.addEventListener('submit', (e) => this.handleUploadSubmit(e));
        this.uploadCreatorField?.addEventListener('click', () => this.uploadCreatorInput?.focus());
        this.uploadUrl?.addEventListener('input', () => this.queueUploadDurationDetection());
        this.uploadUrl?.addEventListener('blur', () => this.detectUploadDuration());
        this.uploadDuration?.addEventListener('input', () => {
            if (this.uploadDuration.value.trim() !== this.detectedDurationValue) {
                this.detectedDurationSource = '';
                this.detectedDurationValue = '';
            }
        });
        this.uploadCreatorInput?.addEventListener('keydown', (e) => this.handleCreatorInputKeydown(e));
        this.uploadCreatorInput?.addEventListener('input', () => this.queueCreatorSuggestions());
        this.uploadCreatorInput?.addEventListener('blur', () => {
            setTimeout(() => {
                this.addCreatorFromInput();
                this.hideCreatorSuggestions();
            }, 120);
        });
        this.uploadCreatorTags?.addEventListener('click', (e) => {
            const removeBtn = e.target.closest('.creator-tag-remove');
            if (!removeBtn) return;
            this.removeCreator(removeBtn.dataset.creator);
        });
        this.creatorSuggestionsEl?.addEventListener('mousedown', (e) => {
            const option = e.target.closest('.creator-suggestion-item');
            if (!option) return;
            e.preventDefault();
            this.selectCreatorSuggestion(option.dataset.creator);
        });

        window.addEventListener('open-upload-modal', (e) => {
            this.openUploadModal(e.detail);
        });

        window.addEventListener('remove-continue-watching', (e) => {
            this.handleRemoveContinueWatching(e.detail);
        });

        window.addEventListener('toggle-favorite', (e) => {
            this.handleToggleFavorite(e.detail);
        });

        this.watchBackBtn?.addEventListener('click', () => this.goBackFromWatchPage());
        this.watchHeaderBackBtn?.addEventListener('click', () => this.goBackFromWatchPage());
        this.multiWatchOpenBtn?.addEventListener('click', () => void this.openMultiWatchPicker());
        this.multiWatchCloseBtn?.addEventListener('click', () => this.closeMultiWatchPicker());
        this.multiWatchCancelBtn?.addEventListener('click', () => this.closeMultiWatchPicker());
        this.multiWatchModal?.querySelector('.modal-overlay')?.addEventListener('click', () => this.closeMultiWatchPicker());
        this.multiWatchCountSelect?.addEventListener('change', () => this.setMultiWatchTargetCount());
        this.multiWatchFilterInput?.addEventListener('input', () => this.renderMultiWatchPicker());
        this.multiWatchPickerGrid?.addEventListener('click', (event) => {
            const card = event.target.closest('[data-multi-watch-video-id]');
            if (card) this.toggleMultiWatchSelection(card.dataset.multiWatchVideoId);
        });
        this.multiWatchStartBtn?.addEventListener('click', () => this.startSelectedMultiWatch());
        document.addEventListener('keydown', (e) => this.handleWatchShortcuts(e));
        this.watchDescriptionToggle?.addEventListener('click', () => {
            this.setWatchDescriptionExpanded(this.watchDescription?.classList.contains('is-collapsed'));
        });

        window.addEventListener('open-creator-page', (e) => {
            if (!e.detail) return;
            this.closeWatchPage({ restoreBrowse: false });
            this.openCreatorPage(e.detail);
        });

        this.creatorAvatarInput?.addEventListener('change', (e) => {
            this.handleCreatorAvatarFile(e.target.files?.[0]);
            e.target.value = '';
        });

        window.addEventListener('show-delete-modal', (e) => {
            const video = e.detail;

            this.pendingDeleteVideo = video;

            document.getElementById('delete-video-title').textContent =
                `Delete "${video.title}"?`;

            document.getElementById('delete-video-message').textContent =
                `${video.creator} â€¢ ${video.category}`;

            document.getElementById('delete-video-thumb').src =
                normalizeThumbnailUrl(video.thumbnailUrl);

            this.deleteModal.classList.remove('hidden');
        });

        this.cancelDeleteBtn.addEventListener('click', () => {
            this.deleteModal.classList.add('hidden');
            this.pendingDeleteVideo = null;
        });

        this.confirmDeleteBtn.addEventListener('click', async () => {
            if (!this.pendingDeleteVideo) return;

            try {
                await videoService.deleteVideo(this.pendingDeleteVideo.id);
                showToast('Video deleted successfully', 'success');
                await this.loadInitialData();
                await this.prepareCreatorAvatarsAndRender();
                this.deleteModal.classList.add('hidden');
                this.pendingDeleteVideo = null;
            } catch (error) {
                showToast('Failed to delete video', 'error');
            }
        });
        window.addEventListener('delete-custom-video', (e) => {
            // This is now handled by confirmDeleteBtn click listener
        });
        document
        .querySelector('.delete-backdrop')
        .addEventListener('click', () => {
            this.deleteModal.classList.add('hidden');
            this.pendingDeleteVideo = null;
        });
        
    }

    updateNavActive() {
        this.navExplore.classList.toggle('active', this.currentView === 'explore');
        this.navFavorites.classList.toggle('active', this.currentView === 'favorites');
        this.heroStarsBtn?.classList.toggle('active', this.currentView === 'stars');
    }

    updatePageChrome() {
        const isCreatorView = this.currentView === 'creator';
        const isWatchView = this.currentView === 'watch';
        const isStarsView = this.currentView === 'stars';
        const isContinueWatchingView = this.currentView === 'continue';
        const isSearchActive = Boolean(this.searchQuery?.trim()) && this.currentView === 'explore';
        const hideBrowse = isCreatorView || isWatchView || isStarsView || isContinueWatchingView;
        const hideVideoGrid = isWatchView || isStarsView || isContinueWatchingView;

        this.heroSection?.classList.toggle('hidden', hideBrowse || isSearchActive);
        this.filtersNavigation?.classList.toggle('hidden', hideBrowse || isSearchActive);
        this.continueWatchingSection?.classList.toggle('hidden', hideBrowse || isSearchActive || !this.user);
        this.mainVideosSection?.classList.toggle('hidden', hideVideoGrid);
        if (this.watchHeaderBackBtn) this.watchHeaderBackBtn.hidden = !isWatchView;
        this.creatorProfileSection?.classList.toggle('hidden', !isCreatorView);
        this.watchPageSection?.classList.toggle('hidden', !isWatchView);
        this.starsPageSection?.classList.toggle('hidden', !isStarsView);
        this.continueWatchingPageSection?.classList.toggle('hidden', !isContinueWatchingView);
        document.body.classList.toggle('watch-view-active', isWatchView);
    }

    restoreBrowseStateFromUrl() {
        const params = new URLSearchParams(window.location.search);
        this.searchQuery = (params.get('q') || '').toLowerCase();
        this.currentCategory = params.get('category') || 'All';
        this.videoSortMode = this.normalizeVideoSortMode(params.get('sort') || this.videoSortMode);
        this.currentPage = Math.max(1, parseInt(params.get('page') || '1', 10));

        if (this.searchInput) {
            this.searchInput.value = this.searchQuery;
        }

        document.querySelectorAll('.filter-btn').forEach(button => {
            button.classList.toggle('active', button.dataset.category === this.currentCategory);
        });
    }

    getStarsPageFromUrl() {
        return Math.max(1, parseInt(new URLSearchParams(window.location.search).get('starsPage') || '1', 10));
    }

    buildBrowseUrl() {
        const params = new URLSearchParams();
        if (this.searchQuery) params.set('q', this.searchQuery);
        if (this.currentCategory && this.currentCategory !== 'All') params.set('category', this.currentCategory);
        if (this.videoSortMode && this.videoSortMode !== 'recent') params.set('sort', this.videoSortMode);
        if (this.currentPage > 1) params.set('page', String(this.currentPage));

        const query = params.toString();
        return query ? `/?${query}` : '/';
    }

    buildStarsUrl(letter = 'All', page = 1) {
        const params = new URLSearchParams();
        if (page > 1) params.set('starsPage', String(page));

        const query = params.toString();
        const hash = this.getStarsHash(letter);
        return query ? `/?${query}${hash}` : `/${hash}`;
    }

    syncBrowseUrl({ push = false } = {}) {
        const url = this.buildBrowseUrl();
        if (push) history.pushState(null, '', url);
        else history.replaceState(null, '', url);
    }

    async goHome({ replace = true, reload = true } = {}) {
        this.closeMobileNav();
        this.closeWatchPage({ restoreBrowse: false });
        this.closeStarsPage({ restoreBrowse: false });

        this.currentView = 'explore';
        this.currentCreatorProfile = null;
        this.currentPage = 1;
        this.currentCategory = 'All';
        this.searchQuery = '';
        this.hideSearchSuggestions();

        if (this.searchInput) this.searchInput.value = '';
        document.querySelectorAll('.filter-btn').forEach(button => {
            button.classList.toggle('active', button.dataset.category === 'All');
        });

        const homeUrl = '/';
        if (replace) history.replaceState(null, '', homeUrl);
        else history.pushState(null, '', homeUrl);

        this.updateNavActive();
        this.updatePageChrome();

        if (!reload) {
            this.render();
            return;
        }

        await this.loadInitialData();
        await this.setupHero();
        this.prepareCreatorAvatarsAndRender();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    videoMatchesCurrentBrowse(video) {
        if (!video) return false;
        if (this.currentCategory !== 'All' && video.category !== this.currentCategory) {
            return false;
        }

        const query = String(this.searchQuery || '').trim().toLowerCase();
        if (!query) return true;

        return [video.title, video.description, video.creator, video.category]
            .some(value => String(value || '').toLowerCase().includes(query));
    }

    videoMatchesCreator(video, creatorName) {
        const target = String(creatorName || '').trim().toLowerCase();
        return Boolean(target) && parseCreators(video?.creator)
            .some(name => name.toLowerCase() === target);
    }

    async refreshCurrentViewAfterVideoSave(savedVideo, { isEdit = false } = {}) {
        this.allCreators = [];

        // A normal upload should not reload the entire catalogue. The save API
        // already returns the complete record, so update the visible Explore page
        // from that response and render it immediately.
        if (this.currentView === 'explore' && savedVideo) {
            const existingIndex = this.videos.findIndex(video => video.id === savedVideo.id);
            const matchesCurrentBrowse = this.videoMatchesCurrentBrowse(savedVideo);
            let nextVideos = [...this.videos];

            if (existingIndex >= 0) {
                nextVideos.splice(existingIndex, 1);
                if (!matchesCurrentBrowse) this.totalVideos = Math.max(0, this.totalVideos - 1);
            }

            if (matchesCurrentBrowse) {
                if (!isEdit || existingIndex < 0) this.totalVideos += 1;
                if (this.currentPage === 1 || existingIndex >= 0) {
                    nextVideos.push(savedVideo);
                }
            }

            this.videos = this.sortVideoList(nextVideos, this.videoSortMode)
                .slice(0, this.itemsPerPage);
            this.filteredVideos = this.videos;
            this.prepareCreatorAvatarsAndRender();
            return;
        }

        if (this.currentView === 'creator') {
            const creatorName = this.currentCreatorProfile?.name || this.getCreatorFromLocation();
            if (creatorName) {
                await this.openCreatorPage(creatorName, { updateUrl: false });
                return;
            }
        }

        if (this.currentView === 'stars') {
            await this.openStarsPage({
                letter: this.starsLetterFilter,
                page: this.starsCurrentPage,
                updateUrl: false,
            });
            return;
        }

        if (this.currentView === 'watch' && this.activeWatchVideo?.id) {
            await this.openWatchPageById(this.activeWatchVideo.id, { updateUrl: false });
            return;
        }

        await this.loadInitialData();
        await this.setupHero();
        this.prepareCreatorAvatarsAndRender();
    }

    async executeSearch(query, { push = false } = {}) {
        this.closeWatchPage({ restoreBrowse: false });
        this.closeStarsPage({ restoreBrowse: false });

        this.searchQuery = String(query || '').trim().toLowerCase();
        this.currentPage = 1;
        this.currentView = 'explore';
        this.currentCreatorProfile = null;

        if (this.searchInput && this.searchInput.value.toLowerCase() !== this.searchQuery) {
            this.searchInput.value = this.searchQuery;
        }

        this.syncBrowseUrl({ push });
        this.updateNavActive();
        this.updatePageChrome();
        this.hideSearchSuggestions();
        await this.applyFilters({ resetPage: false });
    }

    async restoreBrowseViewFromHistory() {
        this.restoreBrowseStateFromUrl();
        this.currentView = 'explore';
        this.currentCreatorProfile = null;
        this.updateNavActive();
        this.updatePageChrome();
        await this.loadPage(this.currentPage, { force: true });
    }

    getStarsFromHash() {
        if (!window.location.hash.startsWith('#stars')) return null;
        const match = window.location.hash.match(/^#stars(?:=([A-Za-z]))?$/);
        if (!match) return null;
        return match[1] ? match[1].toUpperCase() : 'All';
    }

    getStarsHash(letter = 'All') {
        return letter === 'All' ? '#stars' : `#stars=${letter}`;
    }

    isContinueWatchingRoute() {
        return window.location.hash === '#continue-watching';
    }

    getVideoFromHash() {
        const match = window.location.hash.match(/^#watch=(.+)$/);
        return match ? decodeURIComponent(match[1]).trim() : '';
    }

    getVideoFromLocation() {
        const match = window.location.pathname.match(/^\/watch\/([^/]+)\/?$/i);
        return match ? decodeURIComponent(match[1]).trim() : this.getVideoFromHash();
    }

    async openContinueWatchingPage(options = {}) {
        this.closeWatchPage({ restoreBrowse: false });
        this.closeStarsPage({ restoreBrowse: false });
        this.currentView = 'continue';
        this.currentCreatorProfile = null;
        this.closeMobileNav();
        this.hideSearchSuggestions();

        if (options.updateUrl !== false) {
            history.pushState({ streamXContinueWatching: true }, '', '/#continue-watching');
        }

        this.updateNavActive();
        this.updatePageChrome();
        await this.renderContinueWatchingPage();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async loadContinueWatchingVideos() {
        const watchedVideos = await userService.getContinueWatching();
        const continueVideos = (watchedVideos || [])
            .map(item => item?.video ? {
                ...item.video,
                progress: {
                    timestamp: item.timestamp,
                    duration: item.duration,
                    percent: item.percent,
                },
            } : item)
            .filter(video => video?.id && video?.videoUrl && video?.thumbnailUrl);

        this.continueWatchingVideos = continueVideos;
        return continueVideos;
    }

    async renderContinueWatchingPage() {
        if (!this.continueWatchingPageGrid) return;

        try {
            const videos = await this.loadContinueWatchingVideos();
            await this.prefetchCreatorAvatars(videos);
            this.continueWatchingPageGrid.innerHTML = '';
            videos.forEach(video => {
                this.continueWatchingPageGrid.appendChild(
                    this.createCard(video, video.progress, { showContinueRemove: true })
                );
            });
            this.continueWatchingPageEmpty?.classList.toggle('hidden', videos.length > 0);
            this.backfillMissingDurations(videos);
        } catch (error) {
            this.continueWatchingVideos = [];
            this.continueWatchingPageGrid.innerHTML = '';
            this.continueWatchingPageEmpty?.classList.remove('hidden');
        }
    }

    async openWatchPageById(videoId, options = {}) {
        let video = [...this.videos, ...this.filteredVideos, ...this.continueWatchingVideos]
            .find(item => item?.id === videoId);

        if (!video) {
            try {
                video = await videoService.fetchVideoById(videoId);
            } catch (error) {
                showToast('Video not found', 'error');
                return;
            }
        }

        this.openWatchPage(video, options);
    }

    openWatchPage(video, options = {}) {
        if (!video?.videoUrl) {
            showToast('Video source is missing. Please refresh and try again.', 'error');
            return;
        }

        this.resetMultiWatchMode();
        this.activeWatchVideo = video;
        this.currentView = 'watch';
        this.currentCreatorProfile = null;
        this.closeMobileNav();
        this.hideSearchSuggestions();
        this.updateNavActive();
        this.updatePageChrome();

        document.getElementById('watch-title').textContent = video.title;
        document.getElementById('watch-category').textContent = video.category;
        document.getElementById('watch-views').innerHTML = `<i class="fas fa-eye"></i> ${this.formatNumber(video.views)} views`;
        document.getElementById('watch-duration').innerHTML = `<i class="fas fa-clock"></i> ${this.formatDurationDisplay(video.duration)}`;
        this.watchDescription.textContent = video.description || 'No description available.';
        this.setWatchDescriptionExpanded(false);
        requestAnimationFrame(() => {
            const isLongDescription = this.watchDescription.scrollHeight > this.watchDescription.clientHeight + 1;
            this.watchDescriptionToggle.hidden = !isLongDescription;
        });

        this.renderWatchCreatorStrip(video);
        this.prefetchCreatorAvatars([video]).then(() => {
            this.renderWatchCreatorStrip(video);
        });

        if (options.updateUrl !== false) {
            history.pushState(
                { streamXWatch: true },
                '',
                `/watch/${encodeURIComponent(video.id)}`
            );
        }

        this.renderSingleWatchPlayer(video);

        this.renderRelatedVideos(video);

        this.watchPageSection?.querySelector('.watch-main')?.scrollTo({ top: 0, behavior: 'smooth' });
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    closeWatchPage(options = { restoreBrowse: true }) {
        this.clearPlayerProgressTracking();

        this.activeWatchVideo = null;
        this.mainPlayer = null;
        this.multiWatchVideos = [];
        this.resetMultiWatchMode();
        if (this.playerContainer) this.playerContainer.innerHTML = '';

        if (this.currentView !== 'watch') return;

        this.currentView = 'explore';
        this.updateNavActive();
        this.updatePageChrome();

        if (options.restoreBrowse !== false) {
            this.restoreBrowseStateFromUrl();
            history.replaceState(null, '', this.buildBrowseUrl());
            this.loadPage(this.currentPage, { force: true });
        }
    }

    setWatchDescriptionExpanded(expanded) {
        if (!this.watchDescription || !this.watchDescriptionToggle) return;

        this.watchDescription.classList.toggle('is-collapsed', !expanded);
        this.watchDescriptionToggle.textContent = expanded ? 'Show less' : 'Show more';
        this.watchDescriptionToggle.setAttribute('aria-expanded', String(expanded));
    }

    goBackFromWatchPage() {
        if (history.state?.streamXWatch) {
            history.back();

            // In some embedded browsers a history entry can exist without
            // dispatching popstate. Keep Back useful instead of leaving the
            // viewer on the same watch page.
            window.clearTimeout(this.watchBackFallbackTimer);
            this.watchBackFallbackTimer = window.setTimeout(() => {
                this.watchBackFallbackTimer = null;
                if (this.currentView === 'watch' && this.getVideoFromLocation()) {
                    this.closeWatchPage({ restoreBrowse: true });
                }
            }, 400);
            return;
        }

        // A directly opened watch URL has no in-app history entry to return to.
        this.closeWatchPage({ restoreBrowse: true });
    }

    handleWatchShortcuts(e) {
        if (this.currentView !== 'watch') return;

        const target = e.target;
        if (target instanceof HTMLElement && (
            target.matches('input, textarea, select, button, [contenteditable="true"]')
            || target.isContentEditable
        )) {
            return;
        }

        const key = e.key.toLowerCase();
        if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'Backspace')) {
            e.preventDefault();
            this.goBackFromWatchPage();
            return;
        }

        if (key === 'k' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            const multiWatchStage = this.playerContainer?.querySelector('.multi-watch-stage');
            if (multiWatchStage) {
                this.toggleMultiWatchPlayback(multiWatchStage);
                return;
            }
            if (this.mainPlayer?.paused) {
                void this.mainPlayer.play();
            } else {
                this.mainPlayer?.pause();
            }
            return;
        }

        if (key === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && this.mainPlayer) {
            e.preventDefault();
            const isFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
            const fullscreenTarget = this.playerContainer?.querySelector('.multi-watch-stage') || this.mainPlayer;

            if (isFullscreen) {
                if (document.exitFullscreen) {
                    void document.exitFullscreen();
                } else if (document.webkitExitFullscreen) {
                    document.webkitExitFullscreen();
                }
                return;
            }

            if (fullscreenTarget.requestFullscreen) {
                void fullscreenTarget.requestFullscreen();
            } else if (fullscreenTarget.webkitRequestFullscreen) {
                fullscreenTarget.webkitRequestFullscreen();
            } else if (fullscreenTarget === this.mainPlayer && this.mainPlayer.webkitEnterFullscreen) {
                // iPhone Safari's native video fullscreen mode.
                this.mainPlayer.webkitEnterFullscreen();
            }
            return;
        }

        if (!e.ctrlKey || e.altKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            return;
        }

        if (!this.mainPlayer) return;

        e.preventDefault();
        const change = e.key === 'ArrowRight' ? 10 : -10;
        const nextTime = Math.max(0, (this.mainPlayer?.currentTime || 0) + change);
        const duration = this.mainPlayer?.duration;
        this.mainPlayer.currentTime = Number.isFinite(duration)
            ? Math.min(nextTime, duration)
            : nextTime;
    }

    closeMobileNav() {
        if (!this.headerNav || !this.hamburgerMenu) return;

        this.headerNav.classList.remove('active');
        this.mobileNavBackdrop?.classList.remove('active');
        document.body.classList.remove('mobile-nav-open');
        this.hamburgerMenu.setAttribute('aria-expanded', 'false');
        this.hamburgerMenu.setAttribute('aria-label', 'Open navigation menu');
        this.hamburgerMenu.querySelector('i')?.classList.replace('fa-times', 'fa-bars');
    }

    toggleMobileNav() {
        const isOpening = !this.headerNav.classList.contains('active');
        if (!isOpening) {
            this.closeMobileNav();
            return;
        }

        this.headerNav.classList.add('active');
        this.mobileNavBackdrop?.classList.add('active');
        document.body.classList.add('mobile-nav-open');
        this.hamburgerMenu.setAttribute('aria-expanded', 'true');
        this.hamburgerMenu.setAttribute('aria-label', 'Close navigation menu');
        this.hamburgerMenu.querySelector('i')?.classList.replace('fa-bars', 'fa-times');
    }

    async setupHero() {
        let featured = null;

        try {
            featured = await videoService.fetchFeaturedVideo();
        } catch {
            if (this.videos.length === 0) return;
            const randomIdx = Math.floor(Math.random() * this.videos.length);
            featured = this.videos[randomIdx];
        }

        if (!featured) return;

        this.heroSection.style.backgroundImage = `url(${normalizeThumbnailUrl(featured.thumbnailUrl)})`;
        this.heroTitle.textContent = featured.title;
        this.heroDesc.textContent = featured.description;

        this.heroPlayBtn.onclick = () => this.openModal(featured);
        this.heroWLBtn.onclick = async () => {
            if (!this.user) {
                this.openLoginModal();
                return;
            }
            try {
                await userService.addToWatchlist(featured.id);
                this.favoriteIds.add(featured.id);
                this.heroWLBtn.innerHTML = '<i class="fas fa-check"></i> Added';
                setTimeout(() => {
                    this.heroWLBtn.innerHTML = '<i class="fas fa-plus"></i> Add to List';
                }, 2000);
                showToast('Added to watchlist', 'success');
            } catch (error) {
                showToast('Failed to add to watchlist', 'error');
            }
        };
    }

    async openStarsPage(options = {}) {
        const letter = options.letter || this.starsLetterFilter || 'All';

        this.closeWatchPage({ restoreBrowse: false });
        this.currentView = 'stars';
        this.starsLetterFilter = letter;
        if (options.page != null) {
            this.starsCurrentPage = options.page;
        } else if (options.updateUrl === false) {
            this.starsCurrentPage = this.getStarsPageFromUrl();
        } else {
            this.starsCurrentPage = 1;
        }
        this.currentCreatorProfile = null;
        this.closeMobileNav();
        this.hideSearchSuggestions();
        this.updateNavActive();
        this.updatePageChrome();

        if (this.starsLetterFilterEl) {
            this.starsLetterFilterEl.value = letter;
        }
        this.renderStarsAlphabetBar();

        if (options.updateUrl !== false) {
            history.pushState(null, '', this.buildStarsUrl(letter, this.starsCurrentPage));
        }

        if (!this.starsCreatorList) return;

        this.starsCreatorList.innerHTML = `
            <div class="stars-loading-state">
                <span class="stars-loading-spinner"></span>
                <p>Loading creators...</p>
            </div>
        `;

        try {
            // Fetch a fresh server-side directory so creator totals always include
            // every video in the library, not just the current browse page.
            const result = await videoService.fetchAllCreators();
            this.allCreators = result.creators || [];
            this.creatorVideoStats = Object.fromEntries(
                Object.entries(result.stats || {}).map(([key, stats]) => [key, {
                    ...stats,
                    count: Number(stats.count) || 0,
                    views: Number(stats.views) || 0,
                    latestUpload: stats.latestUpload ? new Date(stats.latestUpload) : null,
                }])
            );
            this.creatorVideoCounts = Object.fromEntries(
                Object.entries(this.creatorVideoStats).map(([key, stats]) => [key, stats.count])
            );
            await this.prefetchCreatorAvatars(this.allCreators.map(name => ({ creator: name })));

            this.renderStarsCreatorList(this.applyStarsFilters(), { preservePage: true });
            this.starsPageSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (error) {
            console.error('Failed to load stars page:', error);
            this.starsCreatorList.innerHTML = `
                <div class="stars-empty-state">
                    <i class="fas fa-exclamation-circle"></i>
                    <p>Could not load creators. Please try again.</p>
                </div>
            `;
        }
    }

    closeStarsPage(options = { restoreBrowse: true }) {
        if (this.currentView !== 'stars') return;

        this.currentView = 'explore';
        this.updateNavActive();
        this.updatePageChrome();

        if (options.restoreBrowse !== false) {
            this.restoreBrowseStateFromUrl();
            history.replaceState(null, '', this.buildBrowseUrl());
            this.loadPage(this.currentPage, { force: true });
        }
    }

    async buildCreatorVideoCounts() {
        this.creatorVideoCounts = {};
        this.creatorVideoStats = {};

        try {
            const result = await videoService.fetchVideos('All', '', 1, 1000);
            (result.videos || []).forEach(video => {
                parseCreators(video?.creator).forEach(name => {
                    const key = getCreatorNameKey(name);
                    const current = this.creatorVideoStats[key] || {
                        name,
                        count: 0,
                        views: 0,
                        latestUpload: null,
                    };
                    const createdAt = video.createdAt ? new Date(video.createdAt) : null;

                    this.creatorVideoCounts[key] = (this.creatorVideoCounts[key] || 0) + 1;
                    current.count += 1;
                    current.views += Number(video.views) || 0;
                    if (createdAt && (!current.latestUpload || createdAt > current.latestUpload)) {
                        current.latestUpload = createdAt;
                    }
                    this.creatorVideoStats[key] = current;
                });
            });
        } catch (error) {
            console.error('Failed to build creator counts:', error);
        }
    }

    getCreatorVideoCount(name) {
        return this.creatorVideoCounts[getCreatorNameKey(name)] || 0;
    }

    getCreatorStats(name) {
        const key = getCreatorNameKey(name);
        return this.creatorVideoStats[key] || {
            name,
            count: this.getCreatorVideoCount(name),
            views: 0,
            latestUpload: null,
        };
    }

    formatCompactNumber(value) {
        const number = Number(value) || 0;
        if (number >= 1000000) return `${(number / 1000000).toFixed(number >= 10000000 ? 0 : 1)}M`;
        if (number >= 1000) return `${(number / 1000).toFixed(number >= 10000 ? 0 : 1)}K`;
        return `${number}`;
    }

    applyStarsFilters() {
        let creators = this.filterCreatorsByLetter(
            this.allCreators,
            this.starsLetterFilter
        );

        if (this.starsSearchQuery) {
            creators = creators.filter(name =>
                String(name || '')
                    .toLowerCase()
                    .includes(this.starsSearchQuery)
            );
        }

        // NEW: Alphabetical Sorting
        if (this.starsSortMode === 'alphabetical') {
            return [...creators].sort((a, b) =>
                a.localeCompare(b)
            );
        }

        return [...creators].sort((a, b) => {
            const aStats = this.getCreatorStats(a);
            const bStats = this.getCreatorStats(b);

            if (this.starsSortMode === 'recent') {
                return (bStats.latestUpload?.getTime?.() || 0)
                    - (aStats.latestUpload?.getTime?.() || 0);
            }

            if (this.starsSortMode === 'most-viewed') {
                return bStats.views - aStats.views;
            }

            if (this.starsSortMode === 'top-rated') {
                return bStats.count - aStats.count || bStats.views - aStats.views;
            }

            return (bStats.views + bStats.count * 1000)
                - (aStats.views + aStats.count * 1000);
        });
    }

    updateStarsCountLabel(creators = [], startIndex = 0, pageCount = creators.length) {
        if (!this.starsCountLabel) return;

        const total = creators.length;
        const rosterTotal = this.allCreators.length;

        if (total === 0) {
            this.starsCountLabel.textContent = this.starsLetterFilter === 'All'
                ? `${rosterTotal} creators`
                : `No creators for ${this.starsLetterFilter}`;
            return;
        }

        const from = startIndex + 1;
        const to = startIndex + pageCount;

        if (total > this.starsItemsPerPage) {
            this.starsCountLabel.textContent = `${from}-${to} of ${total}`;
            return;
        }

        this.starsCountLabel.textContent = `${total} creator${total === 1 ? '' : 's'}`;
    }

    getStarsVisiblePages() {
        const pages = new Set([1, this.starsTotalPages, this.starsCurrentPage]);
        for (let page = this.starsCurrentPage - 1; page <= this.starsCurrentPage + 1; page++) {
            if (page >= 1 && page <= this.starsTotalPages) pages.add(page);
        }

        return [...pages].sort((a, b) => a - b);
    }

    renderStarsPagination() {
        if (!this.starsPaginationControls) return;

        if (this.starsTotalPages <= 1 || this.starsFilteredCreators.length === 0) {
            this.starsPaginationControls.classList.add('hidden');
            this.starsPaginationControls.innerHTML = '';
            return;
        }

        const buttons = [];
        buttons.push(`
            <button type="button" class="stars-page-btn stars-page-nav" data-stars-page="${this.starsCurrentPage - 1}" ${this.starsCurrentPage === 1 ? 'disabled' : ''} aria-label="Previous page">
                <i class="fas fa-chevron-left"></i>
                <span>Prev</span>
            </button>
        `);

        let lastPage = 0;
        this.getStarsVisiblePages().forEach(page => {
            if (lastPage && page - lastPage > 1) {
                buttons.push('<span class="stars-page-ellipsis">...</span>');
            }

            buttons.push(`
                <button type="button" class="stars-page-btn ${page === this.starsCurrentPage ? 'active' : ''}" data-stars-page="${page}" ${page === this.starsCurrentPage ? 'disabled aria-current="page"' : ''}>
                    ${page}
                </button>
            `);
            lastPage = page;
        });

        buttons.push(`
            <button type="button" class="stars-page-btn stars-page-nav" data-stars-page="${this.starsCurrentPage + 1}" ${this.starsCurrentPage === this.starsTotalPages ? 'disabled' : ''} aria-label="Next page">
                <span>Next</span>
                <i class="fas fa-chevron-right"></i>
            </button>
        `);

        this.starsPaginationControls.innerHTML = `
            <div class="stars-pagination-inner">
                <div class="stars-pagination-buttons">${buttons.join('')}</div>
            </div>
        `;
        this.starsPaginationControls.classList.remove('hidden');
    }

    loadStarsPage(page) {
        if (page < 1 || page > this.starsTotalPages || page === this.starsCurrentPage) return;

        this.starsCurrentPage = page;
        history.pushState(null, '', this.buildStarsUrl(this.starsLetterFilter, page));
        this.renderStarsCreatorList(this.starsFilteredCreators, { preservePage: true });
        document.querySelector('.stars-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    renderStarsCreatorCard(name, options = {}) {
        const count = this.getCreatorVideoCount(name);
        const stats = this.getCreatorStats(name);
        const avatarMeta = this.getCreatorAvatarMeta(name);
        const avatarUrl = avatarMeta?.avatarUrl
            ? this.normalizeAvatarDisplayUrl(avatarMeta.avatarUrl)
            : '';
        const meta = `${count === 1 ? '1 video' : `${count} videos`} • ${this.formatCompactNumber(stats.views)} views`;

        return `
            <button type="button" class="stars-card stars-creator-tile" data-creator="${this.escapeHtml(name)}">
                <span class="stars-card-avatar">${renderCreatorMediaHtml(name, avatarMeta, 'stars-card-img')}</span>
                <span class="stars-rank-badge"><i class="fas fa-check"></i></span>
                <span class="stars-card-info">
                    <span class="stars-card-name">${this.escapeHtml(name)}</span>
                    <span class="stars-card-meta">${meta}</span>
                </span>
                <span class="stars-card-play"><i class="fas fa-play"></i></span>
            </button>
        `;
    }

    renderStarsSection(title, creators = [], className = '') {
        if (creators.length === 0) return '';

        return `
            <section class="stars-row-section ${className}">
                <div class="stars-row-head">
                    <h2>${this.escapeHtml(title)}</h2>
                    <span class="stars-row-action">View All</span>
                </div>
                <div class="stars-rail">
                    ${creators.map(name => this.renderStarsCreatorCard(name, {
                        photoShape: className === 'stars-row-round' ? 'circle' : 'square',
                    })).join('')}
                </div>
            </section>
        `;
    }

    renderStarsFilterChips() {
        const chips = [
            ['trending', 'fa-fire', 'Trending'],
            ['alphabetical', 'fa-sort-alpha-down', 'A-Z'],
            ['recent', 'fa-sparkles', 'New Faces'],
            ['most-viewed', 'fa-eye', 'Most Viewed'],
            ['top-rated', 'fa-video', 'Most Videos'],
        ];

        return chips.map(([mode, icon, label]) => `
            <button type="button" class="stars-filter-chip ${this.starsSortMode === mode ? 'active' : ''}" data-stars-mode="${mode}">
                <i class="fas ${icon}"></i>
                <span>${label}</span>
            </button>
        `).join('');
    }

    setStarsSortMode(mode = 'trending') {
        this.starsSortMode = mode;
        this.starsCurrentPage = 1;
        if (this.currentView === 'stars') {
            this.renderStarsCreatorList(this.applyStarsFilters());
        }
    }

    renderStarsAlphabetBar() {
        if (!this.starsAlphabetBar) return;

        const letters = ['All', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
        this.starsAlphabetBar.innerHTML = letters.map(letter => `
            <button
                type="button"
                class="stars-alpha-btn ${letter === this.starsLetterFilter ? 'active' : ''}"
                data-letter="${letter}"
                role="tab"
                aria-selected="${letter === this.starsLetterFilter}"
            >${letter === 'All' ? 'All' : letter}</button>
        `).join('');
    }

    setStarsLetterFilter(letter) {
        const normalized = letter === 'All' ? 'All' : String(letter || 'A').charAt(0).toUpperCase();
        this.starsLetterFilter = normalized;
        this.starsCurrentPage = 1;

        if (this.starsLetterFilterEl) {
            this.starsLetterFilterEl.value = normalized;
        }

        this.renderStarsAlphabetBar();

        if (this.currentView === 'stars') {
            history.replaceState(null, '', this.buildStarsUrl(normalized, 1));
            this.renderStarsCreatorList(this.applyStarsFilters());
        }
    }

    filterCreatorsByLetter(creators = [], letter = 'All') {
        if (!letter || letter === 'All') return creators;

        return creators.filter(name => {
            const first = String(name || '').trim().charAt(0).toUpperCase();
            return first === letter;
        });
    }

    renderStarsCreatorList(creators = [], options = {}) {
        if (!this.starsCreatorList) return;

        this.starsFilteredCreators = creators;

        // Only All Creators should be alphabetical
        const displayCreators = [...creators].sort((a, b) =>
            a.localeCompare(b)
        );

        this.starsTotalPages = Math.max(
            1,
            Math.ceil(displayCreators.length / this.starsItemsPerPage)
        );

        if (!options.preservePage) {
            this.starsCurrentPage = 1;
        } else if (this.starsCurrentPage > this.starsTotalPages) {
            this.starsCurrentPage = this.starsTotalPages;
        }

        const fullRosterCreators = this.allCreators.length ? this.allCreators : creators;
        const showcaseCreators = [...fullRosterCreators].sort((a, b) => {
            const aStats = this.getCreatorStats(a);
            const bStats = this.getCreatorStats(b);
            return (bStats.views + bStats.count * 1000)
                - (aStats.views + aStats.count * 1000);
        });
        const featured = showcaseCreators[0] || creators[0];
        const emptyLabel =
            this.starsLetterFilter === "All"
                ? ""
                : ` for "${this.starsLetterFilter}"`;
        const heroStats = this.getCreatorStats(featured);

        const totalVideos = this.allCreators.reduce(
            (sum, name) => sum + this.getCreatorStats(name).count,
            0
        );

        const totalViews = this.allCreators.reduce(
            (sum, name) => sum + this.getCreatorStats(name).views,
            0
        );

        const avgVideosPerCreator = this.allCreators.length
            ? (totalVideos / this.allCreators.length).toFixed(1)
            : '0';
        const featuredLatestUpload = heroStats.latestUpload
            ? heroStats.latestUpload.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
            })
            : null;

        const trending = showcaseCreators.slice(0, 6);

        const mostViewed = [...showcaseCreators]
            .sort(
                (a, b) =>
                    this.getCreatorStats(b).views -
                    this.getCreatorStats(a).views
            )
            .slice(0, 4);

        const recent = [...showcaseCreators]
            .sort(
                (a, b) =>
                    (this.getCreatorStats(b).latestUpload?.getTime?.() || 0) -
                    (this.getCreatorStats(a).latestUpload?.getTime?.() || 0)
            )
            .slice(0, 6);

        // ONLY ALL CREATORS
        const startIndex =
            (this.starsCurrentPage - 1) * this.starsItemsPerPage;

        const pageCreators = displayCreators.slice(
            startIndex,
            startIndex + this.starsItemsPerPage
        );

        this.updateStarsCountLabel(
            displayCreators,
            startIndex,
            pageCreators.length
        );

        const allCreatorsContent = pageCreators.length
            ? pageCreators
                .map((name) => this.renderStarsCreatorCard(name))
                .join("")
            : `
                <div class="stars-empty-state stars-empty-state--panel">
                    <i class="fas fa-user-slash"></i>
                    <p>No creators found${emptyLabel}.</p>
                </div>
            `;

        this.starsCreatorList.innerHTML = `
            <div class="stars-premium">

                <section class="stars-featured-hero">
                    <div class="stars-featured-bg">
                        ${renderCreatorMediaHtml(
                            featured,
                            this.getCreatorAvatarMeta(featured),
                            "stars-featured-bg-img"
                        )}
                    </div>

                    <div class="stars-featured-content">
                        <p class="stars-kicker">
                            <i class="fas fa-star"></i>
                            Featured Star
                        </p>

                        <h1>${this.escapeHtml(featured)}</h1>

                        <div class="stars-featured-meta">
                            <span>
                                <i class="fas fa-play"></i>
                                ${this.formatNumber(heroStats.count)} Videos
                            </span>

                            <span>
                                <i class="fas fa-eye"></i>
                                ${this.formatCompactNumber(heroStats.views)} Views
                            </span>

                            <span>
                                <i class="fas fa-calendar-alt"></i>
                                ${featuredLatestUpload ? `Latest ${this.escapeHtml(featuredLatestUpload)}` : 'No recent uploads'}
                            </span>
                        </div>

                        <p>
                            ${this.escapeHtml(featured)} has ${this.formatNumber(heroStats.count)} video${heroStats.count === 1 ? '' : 's'} and ${this.formatCompactNumber(heroStats.views)} total views on StreamX.
                        </p>

                        <div class="stars-featured-actions">
                            <button
                                type="button"
                                class="stars-watch-btn"
                                data-creator="${this.escapeHtml(featured)}"
                            >
                                <i class="fas fa-play"></i>
                                Watch Now
                            </button>

                            <button
                                type="button"
                                class="stars-follow-btn"
                                data-creator="${this.escapeHtml(featured)}"
                            >
                                <i class="far fa-heart"></i>
                                View Profile
                            </button>
                        </div>
                    </div>
                </section>

                <div class="stars-premium-search">
                    <i class="fas fa-search"></i>

                    <input
                        id="stars-search-input"
                        type="search"
                        value="${this.escapeHtml(this.starsSearchQuery)}"
                        placeholder="Search creators..."
                        autocomplete="off"
                    >
                </div>

                <div class="stars-filter-row">
                    ${this.renderStarsFilterChips()}
                </div>

                <div class="stars-stats-strip">
                    <div>
                        <i class="fas fa-users"></i>
                        <strong>${this.formatNumber(
                            this.allCreators.length
                        )}</strong>
                        <span>Creators</span>
                    </div>

                    <div>
                        <i class="fas fa-video"></i>
                        <strong>${this.formatNumber(totalVideos)}</strong>
                        <span>Videos</span>
                    </div>

                    <div>
                        <i class="fas fa-eye"></i>
                        <strong>${this.formatCompactNumber(
                            totalViews
                        )}</strong>
                        <span>Views</span>
                    </div>

                    <div>
                        <i class="fas fa-chart-bar"></i>
                        <strong>${this.escapeHtml(avgVideosPerCreator)}</strong>
                        <span>Avg Videos / Creator</span>
                    </div>
                </div>

                ${this.renderStarsSection(
                    "Top Creators",
                    trending,
                    "stars-row-compact"
                )}

                ${this.renderStarsSection(
                    "Most Watched",
                    mostViewed,
                    "stars-row-wide"
                )}

                ${this.renderStarsSection(
                    "Recently Added",
                    recent,
                    "stars-row-round"
                )}

                <section class="stars-row-section">

                   <div class="stars-row-head">
                        <h2>All Creators</h2>

                        <div class="stars-row-head-right">
                            <select id="creator-alpha-filter" class="creator-alpha-filter">
                                <option value="All">A - Z</option>
                                <option value="A">A</option>
                                <option value="B">B</option>
                                <option value="C">C</option>
                                <option value="D">D</option>
                                <option value="E">E</option>
                                <option value="F">F</option>
                                <option value="G">G</option>
                                <option value="H">H</option>
                                <option value="I">I</option>
                                <option value="J">J</option>
                                <option value="K">K</option>
                                <option value="L">L</option>
                                <option value="M">M</option>
                                <option value="N">N</option>
                                <option value="O">O</option>
                                <option value="P">P</option>
                                <option value="Q">Q</option>
                                <option value="R">R</option>
                                <option value="S">S</option>
                                <option value="T">T</option>
                                <option value="U">U</option>
                                <option value="V">V</option>
                                <option value="W">W</option>
                                <option value="X">X</option>
                                <option value="Y">Y</option>
                                <option value="Z">Z</option>
                            </select>

                            <span class="stars-row-action">
                                ${this.starsCountLabel?.textContent || ""}
                            </span>
                        </div>
                    </div>

                    <div class="stars-rail stars-all-grid">
                        ${allCreatorsContent}
                    </div>

                </section>

            </div>
        `;

        this.renderStarsPagination();

        this.starsCreatorList
            .querySelectorAll(".stars-card-img")
            .forEach((img) => {
                img.addEventListener(
                    "error",
                    () => {
                        const wrap = img.closest(".stars-card-avatar");
                        const label = img.alt || "?";

                        if (wrap) {
                            wrap.innerHTML = `
                                <div class="creator-media-placeholder">
                                    ${this.escapeHtml(
                                        getCreatorInitials(label)
                                    )}
                                </div>
                            `;
                        }
                    },
                    { once: true }
                );
            });
            const alphaFilter = document.getElementById("creator-alpha-filter");

            if (alphaFilter) {
                alphaFilter.value = this.starsLetterFilter;

                alphaFilter.onchange = (e) => {
                    this.setStarsLetterFilter(e.target.value);
                };
            }
    }

    async applyFilters({ resetPage = true } = {}) {
        try {
            this.currentCreatorProfile = null;
            if (resetPage) {
                this.currentPage = 1;
            }
            this.totalPages = 1;
            this.totalVideos = 0;
            this.videoGrid.innerHTML = '';
            for (let i = 0; i < this.itemsPerPage; i++) {
                this.videoGrid.appendChild(createSkeletonCard());
            }

            const result = await videoService.fetchVideos(
                this.currentCategory,
                this.searchQuery,
                this.currentPage,
                this.itemsPerPage,
                this.videoSortMode
            );

            this.videos = result.videos || [];
            this.filteredVideos = result.videos || [];
            this.totalPages = result.pages || 1;
            this.totalVideos = result.total || this.filteredVideos.length;

            this.syncBrowseUrl({ push: false });
            this.updatePageChrome();
            this.prepareCreatorAvatarsAndRender();
        } catch (error) {
            showToast('Error loading videos', 'error');
            this.prepareCreatorAvatarsAndRender();
        }
    }

    async prepareCreatorAvatarsAndRender() {
        const videos = [
            ...(this.filteredVideos || []),
            ...(this.continueWatchingVideos || []),
        ];

        // Show video cards immediately. Avatar lookups are decorative and should
        // never hold up the first meaningful paint.
        this.render();
        void this.prefetchCreatorAvatars(videos).then(() => this.render());
    }

    parseViews(viewStr) {
        if (viewStr.includes('M')) return parseFloat(viewStr) * 1000000;
        if (viewStr.includes('K')) return parseFloat(viewStr) * 1000;
        return parseInt(viewStr) || 0;
    }

    normalizeCreators(value) {
        const rawValue = Array.isArray(value) ? value.join(',') : value;
        return String(rawValue || '')
            .split(',')
            .map(name => name.trim())
            .filter(Boolean)
            .join(', ');
    }

    parseCreators(value) {
        return String(value || '')
            .split(',')
            .map(name => name.trim())
            .filter(Boolean)
            .filter((name, index, names) => {
                return names.findIndex(item => item.toLowerCase() === name.toLowerCase()) === index;
            });
    }

    escapeHtml(value = '') {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    syncCreatorInputValue() {
        this.uploadCreator.value = this.normalizeCreators(this.creatorNames);
    }

    renderCreatorTags() {
        if (!this.uploadCreatorTags) return;

        this.uploadCreatorTags.innerHTML = this.creatorNames
            .map(name => `
                <span class="creator-tag">
                    <span>${this.escapeHtml(name)}</span>
                    <button type="button" class="creator-tag-remove" data-creator="${this.escapeHtml(name)}" aria-label="Remove ${this.escapeHtml(name)}">
                        <i class="fas fa-times"></i>
                    </button>
                </span>
            `)
            .join('');

        this.uploadCreatorField?.classList.toggle('has-tags', this.creatorNames.length > 0);
        this.syncCreatorInputValue();
        this.renderCreatorSuggestions();
    }

    setCreators(value) {
        this.creatorNames = this.parseCreators(value);
        if (this.uploadCreatorInput) this.uploadCreatorInput.value = '';
        this.renderCreatorTags();
    }

    addCreator(name) {
        const normalized = String(name || '').trim();
        if (!normalized) return;

        const alreadyExists = this.creatorNames.some(item => item.toLowerCase() === normalized.toLowerCase());
        if (!alreadyExists) {
            this.creatorNames.push(normalized);
            this.renderCreatorTags();
        }
    }

    addCreatorFromInput() {
        const value = this.uploadCreatorInput?.value || '';
        this.parseCreators(value).forEach(name => this.addCreator(name));
        if (this.uploadCreatorInput) this.uploadCreatorInput.value = '';
        this.hideCreatorSuggestions();
    }

    removeCreator(name) {
        this.creatorNames = this.creatorNames.filter(item => item !== name);
        this.renderCreatorTags();
        this.uploadCreatorInput?.focus();
        this.queueCreatorSuggestions();
    }

    handleCreatorInputKeydown(e) {
        if (e.key === 'ArrowDown') {
            if (this.creatorSuggestions.length === 0) return;
            e.preventDefault();
            this.creatorSuggestionIndex = Math.min(this.creatorSuggestionIndex + 1, this.creatorSuggestions.length - 1);
            this.renderCreatorSuggestions();
            return;
        }

        if (e.key === 'ArrowUp') {
            if (this.creatorSuggestions.length === 0) return;
            e.preventDefault();
            this.creatorSuggestionIndex = Math.max(this.creatorSuggestionIndex - 1, 0);
            this.renderCreatorSuggestions();
            return;
        }

        if (e.key === 'Escape') {
            this.hideCreatorSuggestions();
            return;
        }

        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            if (e.key === 'Enter' && this.creatorSuggestionIndex >= 0) {
                this.selectCreatorSuggestion(this.creatorSuggestions[this.creatorSuggestionIndex]);
                return;
            }

            this.addCreatorFromInput();
            return;
        }

        if (e.key === 'Backspace' && !this.uploadCreatorInput.value && this.creatorNames.length > 0) {
            this.creatorNames.pop();
            this.renderCreatorTags();
        }
    }

    getSearchValue() {
        return (this.searchInput?.value || '').trim();
    }

    queueSearchSuggestions() {
        clearTimeout(this.searchSuggestionTimer);

        const search = this.getSearchValue();
        if (!search) {
            this.hideSearchSuggestions();
            return;
        }

        this.searchSuggestionTimer = setTimeout(() => {
            this.loadSearchSuggestions(search);
        }, 180);
    }

    async loadSearchSuggestions(search) {
        try {
            const result = await videoService.fetchSearchSuggestions(search);
            this.searchSuggestions = (result.suggestions || []).slice(0, 8);
            this.searchSuggestionIndex = this.searchSuggestions.length > 0 ? 0 : -1;
            this.renderSearchSuggestions();
        } catch (error) {
            this.hideSearchSuggestions();
        }
    }

    renderSearchSuggestions() {
        if (!this.searchSuggestionsEl || !this.searchInput) return;

        const search = this.getSearchValue();
        if (!search || this.searchSuggestions.length === 0) {
            this.hideSearchSuggestions();
            return;
        }

        const renderVideoSuggestion = (suggestion, index) => {
            const type = suggestion.type || 'title';
            const label = suggestion.label || suggestion.value;
            const iconByType = {
                title: 'fa-film',
                genre: 'fa-tag',
            };
            const hint = type === 'genre' ? 'Browse category' : 'Search video title';

            return `
                <button type="button" class="search-suggestion-item ${index === this.searchSuggestionIndex ? 'active' : ''}" data-index="${index}" data-type="${this.escapeHtml(type)}" data-value="${this.escapeHtml(suggestion.value)}">
                    <span class="search-suggestion-icon"><i class="fas ${iconByType[type] || 'fa-search'}"></i></span>
                    <span class="search-suggestion-content">
                        <span class="search-suggestion-text">${this.escapeHtml(label)}</span>
                        <span class="search-suggestion-hint">${this.escapeHtml(hint)}</span>
                    </span>
                    <span class="search-suggestion-type">${this.escapeHtml(type)}</span>
                </button>
            `;
        };

        const renderCreatorSuggestion = (suggestion, index) => {
            const label = suggestion.label || suggestion.value;
            const meta = {
                avatarUrl: suggestion.avatarUrl,
                focusX: suggestion.avatarFocusX,
                focusY: suggestion.avatarFocusY,
            };

            return `
                <button type="button" class="search-creator-card ${index === this.searchSuggestionIndex ? 'active' : ''}" data-index="${index}" data-type="creator" data-value="${this.escapeHtml(suggestion.value)}">
                    <div class="search-creator-card-media">
                        ${renderCreatorMediaHtml(label, meta, 'search-creator-card-img')}
                    </div>
                    <div class="search-creator-card-body">
                        <span class="search-creator-badge">Featured Creator</span>
                        <span class="search-creator-name">${this.escapeHtml(label)}</span>
                        <span class="search-creator-hint">Browse all uploads from this creator</span>
                        <span class="search-creator-cta">View profile <i class="fas fa-arrow-right"></i></span>
                    </div>
                </button>
            `;
        };

        const creatorSuggestions = [];
        const videoSuggestions = [];
        this.searchSuggestions.forEach((suggestion, index) => {
            if ((suggestion.type || 'title') === 'creator') {
                creatorSuggestions.push({ suggestion, index });
            } else {
                videoSuggestions.push({ suggestion, index });
            }
        });

        const renderGroup = (title, items, renderer) => {
            if (items.length === 0) {
                return `
                    <div class="search-suggestion-group search-suggestion-group--empty">
                        <div class="search-suggestions-header">${title}</div>
                        <p class="search-suggestions-empty">No matches</p>
                    </div>
                `;
            }

            return `
                <div class="search-suggestion-group">
                    <div class="search-suggestions-header">${title}</div>
                    ${items.map(item => renderer(item.suggestion, item.index)).join('')}
                </div>
            `;
        };

        this.searchSuggestionsEl.innerHTML = `
            <div class="search-suggestions-layout">
                <div class="search-suggestions-col search-suggestions-col--creators">
                    ${renderGroup('Creators', creatorSuggestions, renderCreatorSuggestion.bind(this))}
                </div>
                <div class="search-suggestions-col search-suggestions-col--videos">
                    ${renderGroup('Videos', videoSuggestions, renderVideoSuggestion.bind(this))}
                </div>
            </div>
        `;

        this.searchSuggestionsEl.querySelectorAll('.search-creator-card-img').forEach(img => {
            img.addEventListener('error', () => {
                const media = img.closest('.search-creator-card-media');
                const label = img.alt || '?';
                if (media) {
                    media.innerHTML = `<div class="creator-media-placeholder">${this.escapeHtml(getCreatorInitials(label))}</div>`;
                }
            }, { once: true });
        });

        this.searchSuggestionsEl.classList.remove('hidden');
        this.searchInput.setAttribute('aria-expanded', 'true');
    }

    hideSearchSuggestions() {
        this.searchSuggestions = [];
        this.searchSuggestionIndex = -1;
        if (this.searchSuggestionsEl) {
            this.searchSuggestionsEl.innerHTML = '';
            this.searchSuggestionsEl.classList.add('hidden');
        }
        this.searchInput?.setAttribute('aria-expanded', 'false');
    }

    async selectSearchSuggestion(suggestion) {
        const value = typeof suggestion === 'string' ? suggestion : suggestion?.value;
        const type = typeof suggestion === 'string' ? 'title' : suggestion?.type;
        if (!value) return;

        if (type === 'creator') {
            await this.openCreatorPage(value);
            return;
        }

        await this.executeSearch(value, { push: true });
    }

    handleSearchInputKeydown(e) {
        if (e.key === 'ArrowDown') {
            if (this.searchSuggestions.length === 0) return;
            e.preventDefault();
            this.searchSuggestionIndex = Math.min(this.searchSuggestionIndex + 1, this.searchSuggestions.length - 1);
            this.renderSearchSuggestions();
            return;
        }

        if (e.key === 'ArrowUp') {
            if (this.searchSuggestions.length === 0) return;
            e.preventDefault();
            this.searchSuggestionIndex = Math.max(this.searchSuggestionIndex - 1, 0);
            this.renderSearchSuggestions();
            return;
        }

        if (e.key === 'Escape') {
            this.hideSearchSuggestions();
            return;
        }

        if (e.key === 'Enter') {
            e.preventDefault();
            if (this.searchSuggestionIndex >= 0) {
                this.selectSearchSuggestion(this.searchSuggestions[this.searchSuggestionIndex]);
            } else {
                void this.executeSearch(this.searchInput?.value || '', { push: true });
            }
        }
    }

    getCreatorSearchValue() {
        return (this.uploadCreatorInput?.value || '').trim();
    }

    queueCreatorSuggestions() {
        clearTimeout(this.creatorSuggestionTimer);

        const search = this.getCreatorSearchValue();
        if (!search) {
            this.hideCreatorSuggestions();
            return;
        }

        this.creatorSuggestionTimer = setTimeout(() => {
            this.loadCreatorSuggestions(search);
        }, 180);
    }

    async loadCreatorSuggestions(search) {
        try {
            const result = await videoService.fetchCreatorSuggestions(search);
            const selected = new Set(this.creatorNames.map(name => name.toLowerCase()));
            this.creatorSuggestions = (result.creators || [])
                .filter(name => !selected.has(String(name).toLowerCase()))
                .slice(0, 8);
            this.creatorSuggestionIndex = this.creatorSuggestions.length > 0 ? 0 : -1;
            this.renderCreatorSuggestions();
        } catch (error) {
            this.hideCreatorSuggestions();
        }
    }

    renderCreatorSuggestions() {
        if (!this.creatorSuggestionsEl || !this.uploadCreatorInput) return;

        const search = this.getCreatorSearchValue();
        if (!search || this.creatorSuggestions.length === 0) {
            this.hideCreatorSuggestions();
            return;
        }

        this.creatorSuggestionsEl.innerHTML = this.creatorSuggestions
            .map((creator, index) => `
                <button type="button" class="creator-suggestion-item ${index === this.creatorSuggestionIndex ? 'active' : ''}" data-creator="${this.escapeHtml(creator)}">
                    <i class="fas fa-user"></i>
                    <span>${this.escapeHtml(creator)}</span>
                </button>
            `)
            .join('');

        this.creatorSuggestionsEl.classList.remove('hidden');
        this.uploadCreatorInput.setAttribute('aria-expanded', 'true');
    }

    hideCreatorSuggestions() {
        this.creatorSuggestions = [];
        this.creatorSuggestionIndex = -1;
        if (this.creatorSuggestionsEl) {
            this.creatorSuggestionsEl.innerHTML = '';
            this.creatorSuggestionsEl.classList.add('hidden');
        }
        this.uploadCreatorInput?.setAttribute('aria-expanded', 'false');
    }

    selectCreatorSuggestion(name) {
        if (!name) return;
        this.addCreator(name);
        if (this.uploadCreatorInput) this.uploadCreatorInput.value = '';
        this.hideCreatorSuggestions();
        this.uploadCreatorInput?.focus();
    }

    getCreatorAvatarMeta(name) {
        return this.creatorAvatarCache[getCreatorNameKey(name)] || null;
    }

    hasCreatorAvatar(name) {
        return Boolean(this.getCreatorAvatarMeta(name)?.avatarUrl);
    }

    setCreatorAvatarCacheEntry(name, data = {}) {
        const key = getCreatorNameKey(name);
        const current = this.creatorAvatarCache[key] || {};
        this.creatorAvatarCache[key] = {
            avatarUrl: data.avatarUrl ?? current.avatarUrl ?? null,
            focusX: data.focusX ?? data.avatarFocusX ?? current.focusX ?? 50,
            focusY: data.focusY ?? data.avatarFocusY ?? current.focusY ?? 50,
        };
    }

    collectCreatorNamesFromVideos(videos = []) {
        const names = new Set();
        videos.forEach(video => {
            parseCreators(video?.creator).forEach(name => names.add(name));
        });
        return [...names];
    }

    mergeCreatorAvatars(avatarsPayload = {}) {
        Object.entries(avatarsPayload).forEach(([key, data]) => {
            const avatarUrl = typeof data === 'string' ? data : data?.avatarUrl;
            if (!avatarUrl) return;

            this.creatorAvatarCache[key] = {
                avatarUrl,
                focusX: data?.focusX ?? data?.avatarFocusX ?? this.creatorAvatarCache[key]?.focusX ?? 50,
                focusY: data?.focusY ?? data?.avatarFocusY ?? this.creatorAvatarCache[key]?.focusY ?? 50,
            };
        });
    }

    async prefetchCreatorAvatars(videos = []) {
        const names = this.collectCreatorNamesFromVideos(videos);
        const missing = names.filter(name => !this.hasCreatorAvatar(name));
        if (missing.length === 0) return;

        try {
            const result = await videoService.fetchCreatorAvatars(missing);
            this.mergeCreatorAvatars(result.avatars || {});
        } catch (error) {
            console.error('Failed to prefetch creator avatars:', error);
        }
    }

    getCreatorAvatarsLookup() {
        return { ...this.creatorAvatarCache };
    }

    getAvatarFocusPayload() {
        return {
            focusX: Math.min(100, Math.max(0, Number(this.avatarFocusX) || 50)),
            focusY: Math.min(100, Math.max(0, Number(this.avatarFocusY) || 50)),
        };
    }

    setAvatarFocusFromEvent(e) {
        if (!this.avatarPreviewFrame?.querySelector('img')) return;

        const rect = this.avatarPreviewFrame.getBoundingClientRect();
        this.avatarFocusX = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
        this.avatarFocusY = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
        this.syncAvatarFocusDisplay();
    }

    syncAvatarFocusDisplay() {
        const focusStyle = `${this.avatarFocusX}% ${this.avatarFocusY}%`;

        this.avatarPreview?.querySelector('img')?.style.setProperty('object-position', focusStyle);
        this.avatarCirclePreview?.querySelector('img')?.style.setProperty('object-position', focusStyle);

        if (this.avatarFocusMarker && this.avatarPreview?.querySelector('img')) {
            this.avatarFocusMarker.classList.remove('hidden');
            this.avatarFocusMarker.style.left = `${this.avatarFocusX}%`;
            this.avatarFocusMarker.style.top = `${this.avatarFocusY}%`;
        }
    }

    formatDurationDisplay(duration) {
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

    parseDurationInput(value) {
        const input = String(value || '').trim();
        if (!input) return null;

        if (/^\d+$/.test(input)) {
            const seconds = Number(input);
            return seconds > 0 ? seconds : null;
        }

        if (/^\d{1,2}(:\d{1,2}){1,2}$/.test(input)) {
            const parts = input.split(':').map(Number);
            if (parts.some(part => Number.isNaN(part)) || parts.slice(1).some(part => part > 59)) {
                return undefined;
            }

            const seconds = parts.length === 3
                ? parts[0] * 3600 + parts[1] * 60 + parts[2]
                : parts[0] * 60 + parts[1];
            return seconds > 0 ? seconds : null;
        }

        return undefined;
    }

    normalizeVideoSortMode(mode) {
        return ['recent', 'longest', 'views', 'shortest'].includes(mode) ? mode : 'recent';
    }

    getActiveVideoSortMode() {
        return this.currentView === 'creator'
            ? this.creatorSortMode
            : this.videoSortMode;
    }

    getVideoDurationValue(video) {
        const value = Number(video?.duration);
        return Number.isFinite(value) && value > 0 ? value : null;
    }

    sortVideoList(videos = [], mode = 'recent') {
        const normalizedMode = this.normalizeVideoSortMode(mode);
        const getDate = (video) => video?.createdAt ? new Date(video.createdAt).getTime() || 0 : 0;
        const getViews = (video) => Number(video?.views) || 0;
        const getDuration = (video, fallback) => this.getVideoDurationValue(video) ?? fallback;

        return [...videos].sort((a, b) => {
            if (normalizedMode === 'views') {
                return getViews(b) - getViews(a) || getDate(b) - getDate(a);
            }

            if (normalizedMode === 'longest') {
                return getDuration(b, -1) - getDuration(a, -1) || getDate(b) - getDate(a);
            }

            if (normalizedMode === 'shortest') {
                return getDuration(a, Number.MAX_SAFE_INTEGER) - getDuration(b, Number.MAX_SAFE_INTEGER) || getDate(b) - getDate(a);
            }

            return getDate(b) - getDate(a);
        });
    }

    getVideoSortOptions() {
        return [
            ['recent', 'fa-clock', 'Recent'],
            ['longest', 'fa-hourglass-end', 'Longest'],
            ['views', 'fa-eye', 'Views'],
            ['shortest', 'fa-hourglass-start', 'Shortest'],
        ];
    }

    renderVideoSortControls() {
        if (!this.videoSortControls) return;

        const shouldShow = ['explore', 'creator', 'favorites'].includes(this.currentView);
        if (!shouldShow) {
            this.videoSortControls.classList.add('hidden');
            this.videoSortControls.innerHTML = '';
            return;
        }

        const activeMode = this.getActiveVideoSortMode();
        this.videoSortControls.innerHTML = this.getVideoSortOptions().map(([mode, icon, label]) => `
            <button type="button" class="video-sort-btn ${activeMode === mode ? 'active' : ''}" data-video-sort="${mode}">
                <i class="fas ${icon}"></i>
                <span>${label}</span>
            </button>
        `).join('');
        this.videoSortControls.classList.remove('hidden');
    }

    updateMainSectionTitle() {
        const titleEl = document.getElementById('main-section-title');
        if (!titleEl) return;

        if (this.currentView === 'favorites') {
            titleEl.textContent = 'My Favorites';
            return;
        }

        if (this.currentView === 'creator' && this.currentCreatorProfile?.name) {
            titleEl.textContent = `${this.currentCreatorProfile.name} Videos`;
            return;
        }

        titleEl.textContent = this.searchQuery
            ? `Search results for "${this.searchQuery}"`
            : this.currentCategory === 'All'
                ? 'Explore All'
                : `${this.currentCategory} Collection`;
    }

    async setVideoSortMode(mode) {
        const normalizedMode = this.normalizeVideoSortMode(mode);

        if (this.currentView === 'creator') {
            this.creatorSortMode = normalizedMode;
            // Keep the creator page's selected sort in its history entry so a
            // video opened from this page returns to the same ordering.
            history.replaceState(
                {
                    ...(history.state || {}),
                    streamXCreator: true,
                    creatorSortMode: normalizedMode,
                },
                '',
                window.location.href
            );
            this.filteredVideos = this.sortVideoList(this.videos, this.creatorSortMode);
            this.render();
            return;
        }

        this.videoSortMode = normalizedMode;

        if (this.currentView === 'favorites') {
            this.render();
            return;
        }

        await this.applyFilters();
    }

    hasKnownDuration(duration) {
        return this.formatDurationDisplay(duration) !== '--:--';
    }

    queueUploadDurationDetection() {
        clearTimeout(this.durationDetectionTimer);
        this.durationDetectionTimer = setTimeout(() => {
            this.detectUploadDuration();
        }, 650);
    }

    async detectUploadDuration(options = {}) {
        const source = this.uploadUrl?.value?.trim() || '';
        if (!source) return null;

        const currentValue = this.uploadDuration?.value?.trim() || '';
        const canOverwrite = options.force || !currentValue || currentValue === this.detectedDurationValue;
        if (!canOverwrite) {
            return this.parseDurationInput(currentValue);
        }

        if (source === this.detectedDurationSource && this.detectedDurationValue) {
            return this.parseDurationInput(this.detectedDurationValue);
        }

        const seconds = await getVideoDurationSeconds(source);
        if (!seconds) return null;

        if ((this.uploadUrl?.value?.trim() || '') !== source) return null;

        const formatted = formatDuration(seconds);
        this.uploadDuration.value = formatted;
        this.detectedDurationSource = source;
        this.detectedDurationValue = formatted;
        return seconds;
    }

    updateLocalVideoDuration(videoId, duration) {
        [
            this.activeWatchVideo,
            ...this.videos,
            ...this.filteredVideos,
            ...this.continueWatchingVideos,
        ].forEach(video => {
            if (video?.id === videoId) video.duration = duration;
        });
    }

    backfillMissingDurations(videos = []) {
        const uniqueVideos = new Map();
        videos.forEach(video => {
            if (!video?.id || !video?.videoUrl || this.hasKnownDuration(video.duration)) return;
            const cachedDuration = VideoStorage.getDuration(video.id);
            if (cachedDuration) {
                video.duration = cachedDuration;
                this.updateVideoDurationUI(video);
                return;
            }
            if (this.durationBackfillIds.has(video.id)) return;
            uniqueVideos.set(video.id, video);
        });

        if (uniqueVideos.size === 0) return;

        uniqueVideos.forEach(video => {
            this.durationBackfillIds.add(video.id);
        });

        void (async () => {
            // Metadata comes from the remote video host. Keep this intentionally
            // small so it cannot compete with loading the visible video cards.
            const queue = [...uniqueVideos.values()];
            const worker = async () => {
                while (queue.length) {
                    const video = queue.shift();
                    if (!video) continue;
                const seconds = await getVideoDurationSeconds(video.videoUrl);
                if (!seconds) continue;

                this.updateLocalVideoDuration(video.id, seconds);
                VideoStorage.saveDuration(video.id, seconds);
                this.updateVideoDurationUI({ ...video, duration: seconds });

                try {
                    const updated = await videoService.updateVideoDuration(video.id, seconds);
                    if (updated?.duration) {
                        this.updateLocalVideoDuration(video.id, updated.duration);
                        this.updateVideoDurationUI(updated);
                    }
                } catch {
                    // Some older/public videos may not be writable by this session.
                }
                }
            };

            await Promise.all(
                Array.from({ length: Math.min(2, queue.length) }, worker)
            );
        })();
    }

    queueGlobalDurationBackfill() {
        // Duration detection now runs only for videos the user can see. Fetching
        // the whole catalogue here made every refresh compete with 1,000 remote
        // metadata requests.
    }

    formatNumber(value) {
        return new Intl.NumberFormat('en-US').format(Number(value) || 0);
    }

    renderCreatorLinksMarkup(creatorValue, className = 'creator-link-chip') {
        const creators = parseCreators(creatorValue);
        if (creators.length === 0) {
            return '';
        }

        return creators.map(name => `
            <button type="button" class="${className}" data-creator="${this.escapeHtml(name)}">
                <span class="creator-link-avatar">${renderCreatorAvatarHtml(name, this.getCreatorAvatarMeta(name), 'creator-link-avatar-img')}</span>
                <span class="creator-link-name">${this.escapeHtml(name)}</span>
            </button>
        `).join('');
    }

    bindCreatorLinkButtons(container) {
        container?.querySelectorAll('[data-creator]').forEach(button => {
            button.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.closeWatchPage({ restoreBrowse: false });
                this.closeStarsPage({ restoreBrowse: false });
                this.openCreatorPage(button.dataset.creator);
            });
        });
    }

    renderWatchCreatorStrip(video) {
        if (!this.watchCreatorStrip) return;

        const creators = parseCreators(video?.creator);
        if (creators.length === 0) {
            this.watchCreatorStrip.innerHTML = '';
            this.watchCreatorStrip.classList.add('hidden');
            return;
        }

        this.watchCreatorStrip.innerHTML = creators.map(name => `
            <button type="button" class="watch-creator-chip" data-creator="${this.escapeHtml(name)}">
                <span class="watch-creator-chip-avatar">${renderCreatorAvatarHtml(name, this.getCreatorAvatarMeta(name), 'watch-creator-chip-img')}</span>
                <span class="watch-creator-chip-text">
                    <span class="watch-creator-chip-label">Creator</span>
                    <span class="watch-creator-chip-name">${this.escapeHtml(name)}</span>
                </span>
                <span class="watch-creator-chip-action">View profile <i class="fas fa-chevron-right"></i></span>
            </button>
        `).join('');

        this.watchCreatorStrip.classList.remove('hidden');
        this.bindCreatorLinkButtons(this.watchCreatorStrip);

        this.watchCreatorStrip.querySelectorAll('.watch-creator-chip-img').forEach(img => {
            img.addEventListener('error', () => {
                const wrap = img.closest('.watch-creator-chip-avatar');
                const label = img.alt || '?';
                if (wrap) {
                    wrap.innerHTML = `<span class="creator-avatar-initials">${this.escapeHtml(getCreatorInitials(label))}</span>`;
                }
            }, { once: true });
        });
    }

    renderModalCreatorPanel() {
        // Watch page uses compact creator strip instead.
    }

    getContinueVisibleCount() {
        if (window.innerWidth <= 767) return 8;
        if (window.innerWidth <= 1024) return 4;
        return 5;
    }

    openContinueAllModal() {
        if (!this.continueAllModal || this.continueWatchingVideos.length === 0) return;

        this.continueAllGrid.innerHTML = '';
        this.continueWatchingVideos.forEach(video => {
            this.continueAllGrid.appendChild(
                this.createCard(video, video.progress, { showContinueRemove: true })
            );
        });

        this.continueAllModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    }

    closeContinueAllModal() {
        this.continueAllModal?.classList.add('hidden');
        if (!this.modal || this.modal.classList.contains('hidden')) {
            document.body.style.overflow = '';
        }
    }

    openCreatorPhotoPreview(imageUrl, creatorName, trigger, photoShape = 'square', photoPosition = '50% 50%') {
        if (!this.creatorPhotoModal || !this.creatorPhotoModalImage || !imageUrl) return;

        this.lastCreatorPhotoTrigger = trigger || null;
        this.creatorPhotoModalImage.src = imageUrl;
        this.creatorPhotoModalImage.style.objectPosition = photoPosition || '50% 50%';
        this.creatorPhotoModalBackdrop.src = imageUrl;
        this.creatorPhotoModalImage.alt = `${creatorName} profile photo`;
        this.creatorPhotoModalTitle.textContent = creatorName;
        this.creatorPhotoModalTitle.dataset.creator = creatorName;
        this.creatorPhotoModalProfileBtn.dataset.creator = creatorName;
        this.creatorPhotoModal.classList.toggle('is-circle-photo', photoShape === 'circle');
        this.creatorPhotoModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        this.creatorPhotoModalClose?.focus();
    }

    closeCreatorPhotoPreview() {
        if (!this.creatorPhotoModal || this.creatorPhotoModal.classList.contains('hidden')) return;

        this.creatorPhotoModal.classList.add('hidden');
        this.creatorPhotoModal.classList.remove('is-circle-photo');
        this.creatorPhotoModalImage?.removeAttribute('src');
        this.creatorPhotoModalBackdrop?.removeAttribute('src');
        if (this.creatorPhotoModalProfileBtn) this.creatorPhotoModalProfileBtn.dataset.creator = '';
        if (!this.modal || this.modal.classList.contains('hidden')) {
            document.body.style.overflow = '';
        }
        this.lastCreatorPhotoTrigger?.focus();
        this.lastCreatorPhotoTrigger = null;
    }

    normalizeAvatarDisplayUrl(url) {
        return normalizeThumbnailUrl(url);
    }

    isValidAvatarUrl(value) {
        const trimmed = String(value || '').trim();
        if (!trimmed) return false;
        if (trimmed.includes('drive.google.com')) return true;
        try {
            const parsed = new URL(trimmed);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
            return false;
        }
    }

    openAvatarPanel() {
        if (!this.user) {
            showToast('Please login to update creator profile photo', 'error');
            this.openLoginModal();
            return;
        }

        if (!this.currentCreatorProfile?.name) return;

        this.avatarPanelSelectedFile = null;
        if (this.avatarPanelObjectUrl) {
            URL.revokeObjectURL(this.avatarPanelObjectUrl);
            this.avatarPanelObjectUrl = null;
        }

        this.avatarFocusX = this.currentCreatorProfile.avatarFocusX ?? 50;
        this.avatarFocusY = this.currentCreatorProfile.avatarFocusY ?? 50;

        if (this.avatarPanelFileInput) this.avatarPanelFileInput.value = '';
        if (this.avatarUrlInput) {
            this.avatarUrlInput.value = this.currentCreatorProfile.avatarUrl || '';
        }

        this.switchAvatarTab(this.currentCreatorProfile.avatarUrl ? 'url' : 'file');
        this.renderAvatarPreview(
            this.currentCreatorProfile.avatarUrl
                ? this.normalizeAvatarDisplayUrl(this.currentCreatorProfile.avatarUrl)
                : null,
            getCreatorInitials(this.currentCreatorProfile.name)
        );

        this.avatarUploadModal?.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    }

    closeAvatarPanel() {
        this.avatarUploadModal?.classList.add('hidden');
        if (this.avatarPanelObjectUrl) {
            URL.revokeObjectURL(this.avatarPanelObjectUrl);
            this.avatarPanelObjectUrl = null;
        }
        this.avatarPanelSelectedFile = null;
        if (!this.modal || this.modal.classList.contains('hidden')) {
            if (!this.continueAllModal || this.continueAllModal.classList.contains('hidden')) {
                document.body.style.overflow = '';
            }
        }
    }

    switchAvatarTab(tabName) {
        this.avatarUploadModal?.querySelectorAll('.avatar-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.tab === tabName);
        });
        this.avatarUploadModal?.querySelectorAll('.avatar-tab-panel').forEach(panel => {
            panel.classList.toggle('active', panel.dataset.panel === tabName);
        });
    }

    renderAvatarPreview(src, fallbackInitials = '?') {
        if (!this.avatarPreview) return;

        if (src) {
            this.avatarPreview.innerHTML = `<img src="${this.escapeHtml(src)}" alt="Avatar preview" class="avatar-preview-img">`;
            this.avatarCirclePreview.innerHTML = `<img src="${this.escapeHtml(src)}" alt="Circle preview" class="avatar-circle-preview-img">`;
            this.syncAvatarFocusDisplay();
            return;
        }

        this.avatarFocusMarker?.classList.add('hidden');
        this.avatarPreview.innerHTML = `
            <div class="avatar-preview-placeholder">${this.escapeHtml(fallbackInitials)}</div>
        `;
        if (this.avatarCirclePreview) {
            this.avatarCirclePreview.innerHTML = `
                <div class="avatar-preview-placeholder"><i class="fas fa-user"></i></div>
            `;
        }
    }

    setAvatarPanelFile(file) {
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            showToast('Please choose a valid image file', 'error');
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            showToast('Image must be smaller than 5MB', 'error');
            return;
        }

        if (this.avatarPanelObjectUrl) {
            URL.revokeObjectURL(this.avatarPanelObjectUrl);
        }

        this.avatarPanelSelectedFile = file;
        this.avatarPanelObjectUrl = URL.createObjectURL(file);
        this.renderAvatarPreview(this.avatarPanelObjectUrl);
        this.switchAvatarTab('file');
    }

    updateAvatarPreviewFromUrl(url) {
        if (!url || !this.isValidAvatarUrl(url)) {
            this.renderAvatarPreview(null, getCreatorInitials(this.currentCreatorProfile?.name || '?'));
            return;
        }

        this.renderAvatarPreview(this.normalizeAvatarDisplayUrl(url));
    }

    async saveAvatarFromPanel() {
        if (!this.currentCreatorProfile?.name) return;

        const activeTab = this.avatarUploadModal?.querySelector('.avatar-tab.active')?.dataset.tab;

        const focus = this.getAvatarFocusPayload();

        try {
            if (activeTab === 'file' && this.avatarPanelSelectedFile) {
                showToast('Uploading profile photo...', 'success');
                const result = await videoService.uploadCreatorAvatarFile(
                    this.currentCreatorProfile.name,
                    this.avatarPanelSelectedFile
                );
                const saved = await videoService.updateCreatorAvatar(
                    this.currentCreatorProfile.name,
                    result.avatarUrl,
                    focus
                );
                this.currentCreatorProfile.avatarUrl = saved.avatarUrl;
                this.currentCreatorProfile.avatarFocusX = saved.focusX;
                this.currentCreatorProfile.avatarFocusY = saved.focusY;
                this.setCreatorAvatarCacheEntry(this.currentCreatorProfile.name, saved);
            } else {
                const avatarUrl = this.avatarUrlInput?.value.trim();
                if (!this.isValidAvatarUrl(avatarUrl)) {
                    showToast('Enter a valid image or Google Drive link', 'error');
                    return;
                }
                const saved = await videoService.updateCreatorAvatar(
                    this.currentCreatorProfile.name,
                    avatarUrl,
                    focus
                );
                this.currentCreatorProfile.avatarUrl = saved.avatarUrl;
                this.currentCreatorProfile.avatarFocusX = saved.focusX;
                this.currentCreatorProfile.avatarFocusY = saved.focusY;
                this.setCreatorAvatarCacheEntry(this.currentCreatorProfile.name, saved);
            }

            this.renderCreatorProfile();
            this.render();
            this.closeAvatarPanel();
            showToast('Profile photo updated', 'success');
        } catch (error) {
            showToast(error.message || 'Failed to update profile photo', 'error');
        }
    }

    async handleCreatorAvatarFile(file) {
        if (!file) return;
        this.setAvatarPanelFile(file);
        this.openAvatarPanel();
    }

    getCreatorFromHash() {
        const match = window.location.hash.match(/^#creator=(.+)$/);
        return match ? decodeURIComponent(match[1]).trim() : '';
    }

    slugifyCreatorName(name) {
        return String(name || '')
            .trim()
            .toLowerCase()
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    getCreatorFromLocation() {
        const match = window.location.pathname.match(/^\/stars\/([^/]+)\/?$/i);
        if (!match) return this.getCreatorFromHash();

        const slug = decodeURIComponent(match[1]).trim().toLowerCase();
        const knownCreators = [
            ...(this.allCreators || []),
            ...this.videos.flatMap(video => parseCreators(video?.creator)),
        ];
        return knownCreators.find(name => this.slugifyCreatorName(name) === slug)
            || slug.replace(/-/g, ' ');
    }

    async loadCreatorDirectoryForRoute() {
        if (this.allCreators.length || !/^\/stars\/[^/]+\/?$/i.test(window.location.pathname)) {
            return;
        }

        try {
            const result = await videoService.fetchAllCreators();
            this.allCreators = result.creators || [];
        } catch (error) {
            // The route still falls back to its readable slug if the directory
            // request is unavailable.
            console.warn('Could not resolve creator route from directory:', error);
        }
    }

    async openCreatorPage(name, options = {}) {
        const creatorName = String(name || '').trim();
        if (!creatorName) return;

        const savedCreatorSort = options.updateUrl === false && history.state?.streamXCreator
            ? history.state.creatorSortMode
            : 'recent';
        const creatorSortMode = this.normalizeVideoSortMode(savedCreatorSort);

        const requestId = ++this.creatorProfileRequestId;

        this.closeWatchPage({ restoreBrowse: false });
        this.closeStarsPage({ restoreBrowse: false });
        this.currentView = 'creator';
        this.currentCreatorProfile = null;
        this.currentPage = 1;
        this.hideSearchSuggestions();
        this.closeMobileNav();
        this.updateNavActive();
        this.updatePageChrome();

        if (this.searchInput) this.searchInput.value = creatorName;

        const titleEl = document.getElementById('main-section-title');
        if (titleEl) titleEl.textContent = `${creatorName} Videos`;

        if (this.creatorProfileSection) {
            this.creatorProfileSection.classList.remove('hidden');
            this.creatorProfileSection.innerHTML = `
                <div class="creator-profile loading">
                    <div class="creator-avatar-placeholder"><i class="fas fa-user"></i></div>
                    <div>
                        <p class="creator-kicker">Creator</p>
                        <h1>${this.escapeHtml(creatorName)}</h1>
                        <p class="creator-subtitle">Loading creator profile...</p>
                    </div>
                </div>
            `;
        }

        this.videoGrid.innerHTML = '';
        for (let i = 0; i < Math.min(this.itemsPerPage, 8); i++) {
            this.videoGrid.appendChild(createSkeletonCard());
        }

        try {
            const result = await videoService.fetchCreatorProfile(creatorName);
            // Do not let an earlier profile request overwrite the active one.
            if (requestId !== this.creatorProfileRequestId || this.currentView !== 'creator') {
                return;
            }

            const resolvedCreatorName = result.creator?.name || creatorName;
            this.currentCreatorProfile = result.creator;
            // The API already filters this list, but preserve the profile
            // boundary in the UI as well. This keeps a newly saved video for a
            // different creator from appearing here during refreshes/races.
            this.videos = (result.videos || []).filter(video =>
                this.videoMatchesCreator(video, resolvedCreatorName)
            );
            this.creatorSortMode = creatorSortMode;
            this.filteredVideos = this.sortVideoList(this.videos, this.creatorSortMode);
            this.totalPages = 1;
            this.totalVideos = this.filteredVideos.length;
            this.searchQuery = '';

            if (result.creator?.avatarUrl) {
                this.setCreatorAvatarCacheEntry(result.creator.name, {
                    avatarUrl: result.creator.avatarUrl,
                    focusX: result.creator.avatarFocusX,
                    focusY: result.creator.avatarFocusY,
                });
            }

            if (options.updateUrl !== false) {
                history.pushState(
                    {
                        streamXCreator: true,
                        creatorSortMode: this.creatorSortMode,
                    },
                    '',
                    `/stars/${this.slugifyCreatorName(result.creator?.name || creatorName)}`
                );
            }

            this.render();
            void this.prefetchCreatorAvatars(this.filteredVideos).then(() => this.render());
            document.getElementById('main-videos-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (error) {
            this.videoGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1">
                    <i class="fas fa-user-slash"></i>
                    <h3>Creator not found</h3>
                    <p>No videos are linked to "${this.escapeHtml(creatorName)}" yet.</p>
                </div>
            `;
            if (this.creatorProfileSection) this.creatorProfileSection.innerHTML = '';
            showToast('Creator profile not found', 'error');
        }
    }

    renderCreatorProfile() {
        if (!this.creatorProfileSection || !this.currentCreatorProfile) return;

        const creator = this.currentCreatorProfile;
        const categories = (creator.categories || []).slice(0, 5);
        const initials = getCreatorInitials(creator.name);
        const canManageAvatar = Boolean(this.user);
        const hasAvatar = Boolean(creator.avatarUrl);
        const focusX = creator.avatarFocusX ?? 50;
        const focusY = creator.avatarFocusY ?? 50;
        const avatarDisplayUrl = hasAvatar ? this.normalizeAvatarDisplayUrl(creator.avatarUrl) : null;

        const avatarInner = hasAvatar
            ? `<button type="button" class="creator-avatar-preview-button" aria-label="View ${this.escapeHtml(creator.name)} profile photo"><img src="${this.escapeHtml(avatarDisplayUrl)}" alt="${this.escapeHtml(creator.name)}" class="creator-avatar-image" style="object-position:${focusX}% ${focusY}%"><span class="creator-avatar-expand-icon" aria-hidden="true"><i class="fas fa-expand"></i></span></button>`
            : `<div class="creator-avatar-placeholder">${this.escapeHtml(initials)}</div>`;

        const avatarActions = canManageAvatar ? `
            <div class="creator-avatar-actions">
                <button type="button" class="creator-avatar-action primary" id="creator-edit-photo-btn" title="Edit profile photo">
                    <i class="fas fa-camera"></i>
                    <span>${hasAvatar ? 'Change Photo' : 'Add Profile Photo'}</span>
                </button>
            </div>
        ` : '';

        const latestUpload = creator.latestUpload
            ? new Date(creator.latestUpload).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
            })
            : null;

        this.creatorProfileSection.innerHTML = `
            <div class="creator-profile ${canManageAvatar ? 'can-manage-avatar' : ''}">
                <div class="creator-avatar-wrap">
                    <div class="creator-avatar ${hasAvatar ? 'has-image' : 'is-placeholder'}">
                        ${avatarInner}
                    </div>
                    ${avatarActions}
                </div>
                <div class="creator-profile-main">
                    <div class="creator-profile-heading">
                        <p class="creator-kicker"><i class="fas fa-star"></i> Creator Profile</p>
                        <h1>${this.escapeHtml(creator.name)}</h1>
                    </div>
                    <p class="creator-subtitle">Premium creator channel with curated uploads and featured content.</p>
                    <div class="creator-stats">
                        <span class="creator-stat-pill"><i class="fas fa-film"></i> <strong>${this.formatNumber(creator.videoCount)}</strong> Videos</span>
                        <span class="creator-stat-pill"><i class="fas fa-eye"></i> <strong>${this.formatNumber(creator.totalViews)}</strong> Views</span>
                        ${latestUpload ? `<span class="creator-stat-pill"><i class="fas fa-calendar-alt"></i> Latest ${this.escapeHtml(latestUpload)}</span>` : ''}
                    </div>
                    ${categories.length ? `
                        <div class="creator-category-list">
                            ${categories.map(category => `<span>${this.escapeHtml(category)}</span>`).join('')}
                        </div>
                    ` : ''}
                </div>
                <button type="button" class="creator-back-btn" id="creator-back-btn">
                    <i class="fas fa-arrow-left"></i> Back to Explore
                </button>
            </div>
        `;

        document.getElementById('creator-back-btn')?.addEventListener('click', () => {
            this.navExplore.click();
        });

        document.getElementById('creator-edit-photo-btn')?.addEventListener('click', () => {
            this.openAvatarPanel();
        });

        this.creatorProfileSection.querySelector('.creator-avatar-preview-button')?.addEventListener('click', (e) => {
            this.openCreatorPhotoPreview(
                avatarDisplayUrl,
                creator.name,
                e.currentTarget,
                'square',
                `${focusX}% ${focusY}%`
            );
        });

        this.creatorProfileSection.querySelector('.creator-avatar-image')?.addEventListener('error', (e) => {
            const img = e.target;
            const wrap = img.closest('.creator-avatar');
            if (!wrap) return;
            wrap.classList.remove('has-image');
            wrap.classList.add('is-placeholder');
            wrap.innerHTML = `<div class="creator-avatar-placeholder">${this.escapeHtml(initials)}</div>`;
        }, { once: true });
    }

    async render() {
        this.videoGrid.innerHTML = '';
        this.renderPagination();
        this.updatePageChrome();
        this.updateMainSectionTitle();
        this.renderVideoSortControls();

        if (this.currentView === 'explore') {
            if (this.creatorProfileSection) this.creatorProfileSection.innerHTML = '';
            this.renderContinueWatching();
            this.renderPage();
        } else if (this.currentView === 'favorites') {
            if (this.creatorProfileSection) this.creatorProfileSection.innerHTML = '';
            this.paginationControls?.classList.add('hidden');
            this.renderFavorites();
        } else if (this.currentView === 'creator') {
            this.continueWatchingSection.classList.add('hidden');
            this.paginationControls?.classList.add('hidden');
            this.renderCreatorProfile();
            this.renderPage();
        } else if (this.currentView === 'continue') {
            this.paginationControls?.classList.add('hidden');
            this.renderContinueWatchingPage();
        }
    }

    async renderContinueWatching() {
        try {
            const shouldShowContinueWatching =
                this.user &&
                this.currentView === 'explore' &&
                !this.searchQuery?.trim();

            if (!shouldShowContinueWatching) {
                this.continueWatchingSection.classList.add('hidden');
                if (!this.user) this.continueWatchingVideos = [];
                return;
            }

            this.continueWatchingSection.classList.remove('hidden');
            const continueVideos = await this.loadContinueWatchingVideos();
            this.continueAllBtn?.classList.remove('hidden');
            this.continueAllBtn.innerHTML = `<i class="fas fa-clock"></i> Continue Watching${continueVideos.length ? ` (${continueVideos.length})` : ''} <i class="fas fa-arrow-right"></i>`;
        } catch (error) {
            this.continueWatchingSection.classList.add('hidden');
            this.continueWatchingVideos = [];
        }
    }

    async handleRemoveContinueWatching(video) {
        if (!video?.id) return;

        try {
            if (this.user) {
                await userService.removeFromHistory(video.id);
            }

            VideoStorage.removeProgress(video.id);
            showToast('Removed from Continue Watching', 'success');
            await this.renderContinueWatching();

            if (this.currentView === 'continue') {
                await this.renderContinueWatchingPage();
            }
        } catch (error) {
            showToast('Failed to remove from Continue Watching', 'error');
        }
    }

    isFavorite(videoId) {
        if (!videoId) return false;
        return this.user ? this.favoriteIds.has(videoId) : VideoStorage.isWatchLater(videoId);
    }

    createCard(video, progress = null, options = {}) {
        return createVideoCard(video, progress, {
            ...options,
            isFavorite: this.isFavorite(video?.id),
            creatorAvatars: this.getCreatorAvatarsLookup(),
        });
    }

    updateFavoriteButton(button, isFavorite) {
        if (!button) return;

        button.classList.toggle('is-favorite', isFavorite);
        button.title = isFavorite ? 'Remove from Favorites' : 'Add to Favorites';
        const icon = `<i class="fas ${isFavorite ? 'fa-check' : 'fa-plus'}"></i>`;
        button.innerHTML = button.classList.contains('card-menu-item')
            ? `${icon} <span>${isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</span>`
            : icon;
    }

    updateFavoriteButtons(videoId, isFavorite) {
        document.querySelectorAll(`.video-card[data-id="${videoId}"] .watch-later-btn`).forEach(button => {
            this.updateFavoriteButton(button, isFavorite);
        });
    }

    async handleToggleFavorite({ video, button }) {
        if (!video?.id) return;

        const wasFavorite = this.isFavorite(video.id);
        this.updateFavoriteButtons(video.id, !wasFavorite);

        try {
            if (!this.user) {
                if (wasFavorite) {
                    VideoStorage.removeWatchLater(video.id);
                    showToast('Removed from local favorites', 'success');
                } else {
                    VideoStorage.saveWatchLater(video.id);
                    showToast('Added to local favorites', 'success');
                }
                return;
            }

            if (wasFavorite) {
                await userService.removeFromWatchlist(video.id);
                this.favoriteIds.delete(video.id);
                showToast('Removed from favorites', 'success');
            } else {
                await userService.addToWatchlist(video.id);
                this.favoriteIds.add(video.id);
                showToast('Added to favorites', 'success');
            }

            if (this.currentView === 'favorites') {
                await this.renderFavorites();
            }
        } catch (error) {
            this.updateFavoriteButtons(video.id, wasFavorite);
            showToast(wasFavorite ? 'Failed to remove from favorites' : 'Failed to add to favorites', 'error');
        }
    }

    async renderPage() {
        if (this.currentPage === 1) {
            this.videoGrid.innerHTML = '';
        }

        const pageVideos = this.filteredVideos;

        if (pageVideos.length === 0 && this.currentPage === 1) {
            this.videoGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1">
                    <i class="fas fa-search"></i>
                    <h3>No videos found</h3>
                    <p>Try adjusting your search or filters</p>
                </div>
            `;

            this.paginationControls?.classList.add('hidden');
            return;
        }

        pageVideos.forEach(video => {
            const progress = VideoStorage.getProgress(video.id);
            this.videoGrid.appendChild(this.createCard(video, progress));
        });

        this.renderPagination();
    }

    async renderFavorites() {
        try {
            if (!this.user) {
                document.getElementById('main-section-title').textContent = 'My Favorites';
                this.continueWatchingSection.classList.add('hidden');
                this.videoGrid.innerHTML = `
                    <div class="empty-state" style="grid-column: 1 / -1">
                        <i class="fas fa-heart"></i>
                        <h3>Login to view favorites</h3>
                        <p>Your saved videos will appear here after login.</p>
                    </div>
                `;
                return;
            }

            const watchlist = await userService.getWatchlist();
            this.favoriteIds = new Set(
                (watchlist || [])
                    .map(video => video?.id)
                    .filter(Boolean)
            );

            this.continueWatchingSection.classList.add('hidden');

            if (!watchlist || watchlist.length === 0) {
                this.videoGrid.innerHTML = `
                    <div class="empty-state" style="grid-column: 1 / -1">
                        <i class="fas fa-heart"></i>
                        <h3>Your heart is empty</h3>
                        <p>Add some videos to your favorites to see them here!</p>
                    </div>
                `;
                return;
            }

            this.videoGrid.innerHTML = '';
            this.sortVideoList(watchlist, this.videoSortMode).forEach(video => {
                const progress = VideoStorage.getProgress(video.id);
                this.videoGrid.appendChild(this.createCard(video, progress));
            });
        } catch (error) {
            showToast('Error loading favorites', 'error');
        }
    }

    getVisiblePages() {
        const pages = new Set([1, this.totalPages, this.currentPage]);
        for (let page = this.currentPage - 1; page <= this.currentPage + 1; page++) {
            if (page >= 1 && page <= this.totalPages) pages.add(page);
        }

        return [...pages].sort((a, b) => a - b);
    }

    renderPagination() {
        if (!this.paginationControls) return;

        if (this.currentView !== 'explore' || this.totalPages <= 1) {
            this.paginationControls.classList.add('hidden');
            this.paginationControls.innerHTML = '';
            return;
        }

        const buttons = [];
        buttons.push(`
            <button class="page-btn page-nav" data-page="${this.currentPage - 1}" ${this.currentPage === 1 ? 'disabled' : ''}>
                <i class="fas fa-chevron-left"></i>
            </button>
        `);

        let lastPage = 0;
        this.getVisiblePages().forEach(page => {
            if (lastPage && page - lastPage > 1) {
                buttons.push('<button type="button" class="page-ellipsis" title="Jump to a page" aria-label="Jump to a page">...</button>');
            }

            buttons.push(`
                <button class="page-btn ${page === this.currentPage ? 'active' : ''}" data-page="${page}" ${page === this.currentPage ? 'disabled' : ''}>
                    ${page}
                </button>
            `);
            lastPage = page;
        });

        buttons.push(`
            <button class="page-btn page-nav" data-page="${this.currentPage + 1}" ${this.currentPage === this.totalPages ? 'disabled' : ''}>
                <i class="fas fa-chevron-right"></i>
            </button>
        `);

        this.paginationControls.innerHTML = buttons.join('');
        this.paginationControls.classList.remove('hidden');
    }

    openPageJumpDialog() {
        if (!this.pageJumpModal || this.totalPages < 2) return;
        this.pageJumpHelp.textContent = `Enter a page from 1 to ${this.totalPages}.`;
        this.pageJumpDialogInput.value = '';
        this.pageJumpModal.classList.remove('hidden');
        requestAnimationFrame(() => this.pageJumpDialogInput?.focus());
    }

    closePageJumpDialog() {
        this.pageJumpModal?.classList.add('hidden');
    }

    submitPageJumpDialog(e) {
        e.preventDefault();
        const value = this.pageJumpDialogInput?.value.trim() || '';
        const page = Number(value);
        if (!/^\d+$/.test(value) || !Number.isInteger(page) || page < 1 || page > this.totalPages) {
            showToast(`Enter a page from 1 to ${this.totalPages}`, 'error');
            this.pageJumpDialogInput?.focus();
            return;
        }

        this.closePageJumpDialog();
        void this.loadPage(page);
    }

    async loadPage(page, { force = false } = {}) {
        if (this.isPageLoading || page < 1) return;
        if (!force && (page > this.totalPages || page === this.currentPage)) return;

        this.isPageLoading = true;
        this.currentPage = page;
        this.videoGrid.innerHTML = '';
        for (let i = 0; i < this.itemsPerPage; i++) {
            this.videoGrid.appendChild(createSkeletonCard());
        }

        try {
            const result = await videoService.fetchVideos(
                this.currentCategory,
                this.searchQuery,
                this.currentPage,
                this.itemsPerPage,
                this.videoSortMode
            );

            this.videos = result.videos || [];
            this.filteredVideos = result.videos || [];
            this.totalPages = result.pages || 1;
            this.totalVideos = result.total || this.filteredVideos.length;
            this.syncBrowseUrl({ push: true });
            this.render();
            void this.prefetchCreatorAvatars(this.filteredVideos).then(() => this.render());
            document.getElementById('main-videos-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (error) {
            showToast('Error loading videos', 'error');
            console.error('Error loading page:', error);
        } finally {
            this.isPageLoading = false;
        }
    }

    getGoogleDriveFileId(url) {
        if (!url) return null;

        // Google Drive's newer video share URLs use docs.google.com/videos/d/<id>/play.
        // They reference the same Drive file and must use our streaming proxy too.
        const filePathMatch = url.match(/(?:drive\.google\.com\/file|docs\.google\.com\/videos)\/d\/([^/?]+)/);
        if (filePathMatch) return filePathMatch[1];

        const queryMatch = url.match(/[?&]id=([^&]+)/);
        if (queryMatch) return queryMatch[1];

        return null;
    }

    isGoogleDocsVideoUrl(url) {
        return typeof url === 'string' && /docs\.google\.com\/videos\/d\/[^/?]+/.test(url);
    }

    getGoogleDrivePreviewUrl(url) {
        const fileId = this.getGoogleDriveFileId(url);
        if (fileId) return `https://drive.google.com/file/d/${fileId}/preview`;
        return url.replace(/\/view(\?.*)?$/, '/preview').replace(/\/open(\?.*)?$/, '/preview');
    }

    getGoogleDriveDirectUrl(url) {
        const fileId = this.getGoogleDriveFileId(url);
        if (!fileId) return null;
        const streamUrl = `${API_BASE_URL}/api/videos/drive-stream/${encodeURIComponent(fileId)}`;
        return this.isGoogleDocsVideoUrl(url) ? `${streamUrl}?source=docs` : streamUrl;
    }

    createNativePlayer(video, src, options = {}) {
        const videoEl = document.createElement('video');
        if (options.id) videoEl.id = options.id;
        videoEl.controls = options.controls ?? true;
        videoEl.autoplay = false;
        videoEl.playsInline = true;
        videoEl.preload = 'metadata';
        if (video.thumbnailUrl) videoEl.poster = normalizeThumbnailUrl(video.thumbnailUrl);
        if (src) videoEl.src = src;
        videoEl.controlsList = options.controlsList || 'nodownload';
        if (options.disablePictureInPicture) videoEl.disablePictureInPicture = true;
        return videoEl;
    }

    resetMultiWatchMode() {
        this.multiWatchCount = 1;
        this.multiWatchVideos = [];
        this.multiWatchPickerRequestId += 1;
        this.playerContainer?.classList.remove('is-multi-watch');
        delete this.playerContainer?.dataset.multiWatchCount;
        this.playerContainer?.style.removeProperty('--multi-watch-count');
    }

    clearPlayerProgressTracking() {
        if (this.progressInterval) {
            clearInterval(this.progressInterval);
            this.progressInterval = null;
        }

        this.playerProgressIntervals.forEach(interval => clearInterval(interval));
        this.playerProgressIntervals.clear();
    }

    renderSingleWatchPlayer(video) {
        if (!this.playerContainer) return;

        this.clearPlayerProgressTracking();
        this.playerContainer.innerHTML = '';
        this.playerContainer.classList.remove('is-multi-watch');
        delete this.playerContainer.dataset.multiWatchCount;
        this.playerContainer.style.removeProperty('--multi-watch-count');
        this.multiWatchVideos = [video];

        const isDriveVideo = Boolean(this.getGoogleDriveFileId(video.videoUrl));
        const source = isDriveVideo
            ? (this.getGoogleDriveDirectUrl(video.videoUrl) || video.videoUrl)
            : video.videoUrl;
        const videoEl = this.createNativePlayer(video, source, { id: 'main-player' });

        if (isDriveVideo) {
            videoEl.addEventListener('error', () => {
                if (!this.playerContainer?.contains(videoEl)) return;
                this.clearPlayerProgressTracking();
                this.playerContainer.innerHTML = '';
                this.playerContainer.appendChild(this.createDriveFallback(video));
                this.mainPlayer = null;
            }, { once: true });
        }

        this.playerContainer.appendChild(videoEl);
        this.mainPlayer = videoEl;

        const progress = VideoStorage.getProgress(video.id);
        if (!isDriveVideo && progress && progress.timestamp > 30) {
            this.showResumePrompt(video, progress);
        } else {
            this.startPlayback(video, videoEl);
        }
    }

    async openMultiWatchPicker() {
        if (!this.multiWatchModal || !this.multiWatchPickerGrid) return;

        this.closeMobileNav();
        this.multiWatchSelection = new Map();
        this.multiWatchTargetCount = Number(this.multiWatchCountSelect?.value) || 2;
        if (this.multiWatchFilterInput) this.multiWatchFilterInput.value = '';
        this.multiWatchModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';

        const requestId = ++this.multiWatchPickerRequestId;
        this.multiWatchPickerGrid.innerHTML = '<p class="multi-watch-picker-message">Loading your videos…</p>';
        this.updateMultiWatchPickerControls();

        const catalog = new Map();
        [
            this.activeWatchVideo,
            ...this.videos,
            ...this.filteredVideos,
            ...this.continueWatchingVideos,
        ].forEach(video => {
            if (video?.id && video?.videoUrl) catalog.set(video.id, video);
        });

        try {
            // The picker must search the whole catalog, not merely the first
            // page of recent uploads. Otherwise older uploads from a creator
            // disappear from its search results.
            const firstPage = await videoService.fetchVideos('All', '', 1, 100, 'recent');
            (firstPage.videos || []).forEach(video => {
                if (video?.id && video?.videoUrl) catalog.set(video.id, video);
            });

            const totalPages = Math.max(Number(firstPage.pages) || 1, 1);
            const remainingPages = Array.from({ length: totalPages - 1 }, (_, index) => index + 2);
            const pages = await Promise.all(
                remainingPages.map(page => videoService.fetchVideos('All', '', page, 100, 'recent'))
            );
            pages.forEach(result => (result.videos || []).forEach(video => {
                if (video?.id && video?.videoUrl) catalog.set(video.id, video);
            }));
        } catch (error) {
            console.error('Failed to load multi-watch picker videos:', error);
        }

        if (requestId !== this.multiWatchPickerRequestId || this.multiWatchModal.classList.contains('hidden')) return;

        this.multiWatchCatalog = [...catalog.values()];
        this.renderMultiWatchPicker();
        this.multiWatchFilterInput?.focus();
    }

    closeMultiWatchPicker() {
        if (!this.multiWatchModal || this.multiWatchModal.classList.contains('hidden')) return;

        this.multiWatchPickerRequestId += 1;
        this.multiWatchModal.classList.add('hidden');
        if (!document.querySelector('.modal:not(.hidden)')) {
            document.body.style.overflow = '';
        }
    }

    setMultiWatchTargetCount() {
        const requestedCount = Number(this.multiWatchCountSelect?.value);
        this.multiWatchTargetCount = [2, 3, 4].includes(requestedCount) ? requestedCount : 2;

        while (this.multiWatchSelection.size > this.multiWatchTargetCount) {
            const lastSelectionId = [...this.multiWatchSelection.keys()].at(-1);
            this.multiWatchSelection.delete(lastSelectionId);
        }

        this.renderMultiWatchPicker();
    }

    toggleMultiWatchSelection(videoId) {
        const video = this.multiWatchCatalog.find(item => item.id === videoId);
        if (!video) return;

        if (this.multiWatchSelection.has(videoId)) {
            this.multiWatchSelection.delete(videoId);
        } else if (this.multiWatchSelection.size >= this.multiWatchTargetCount) {
            showToast(`You can select ${this.multiWatchTargetCount} videos for this layout.`, 'info');
            return;
        } else {
            this.multiWatchSelection.set(videoId, video);
        }

        this.renderMultiWatchPicker();
    }

    updateMultiWatchPickerControls() {
        const selectedCount = this.multiWatchSelection.size;
        const isComplete = selectedCount === this.multiWatchTargetCount;

        if (this.multiWatchSelectionStatus) {
            this.multiWatchSelectionStatus.textContent = isComplete
                ? `${selectedCount} of ${this.multiWatchTargetCount} selected — ready to watch`
                : `${selectedCount} of ${this.multiWatchTargetCount} selected`;
        }

        if (this.multiWatchStartBtn) {
            this.multiWatchStartBtn.disabled = !isComplete;
        }
    }

    renderMultiWatchPicker() {
        if (!this.multiWatchPickerGrid) return;

        const query = this.multiWatchFilterInput?.value.trim().toLowerCase() || '';
        const visibleVideos = this.multiWatchCatalog.filter(video => {
            if (!query) return true;
            return [video.title, video.creator, video.category]
                .some(value => String(value || '').toLowerCase().includes(query));
        });

        this.multiWatchPickerGrid.innerHTML = '';
        this.updateMultiWatchPickerControls();

        if (visibleVideos.length === 0) {
            const message = document.createElement('p');
            message.className = 'multi-watch-picker-message';
            message.textContent = query ? 'No videos match that search.' : 'No playable videos are available yet.';
            this.multiWatchPickerGrid.appendChild(message);
            return;
        }

        visibleVideos.forEach(video => {
            const isSelected = this.multiWatchSelection.has(video.id);
            const card = document.createElement('button');
            card.type = 'button';
            card.className = `multi-watch-picker-card${isSelected ? ' is-selected' : ''}`;
            card.dataset.multiWatchVideoId = video.id;
            card.setAttribute('aria-pressed', String(isSelected));

            const thumbnail = document.createElement('img');
            thumbnail.className = 'multi-watch-picker-thumbnail';
            thumbnail.src = normalizeThumbnailUrl(video.thumbnailUrl);
            thumbnail.alt = '';
            thumbnail.loading = 'lazy';

            const copy = document.createElement('span');
            copy.className = 'multi-watch-picker-copy';
            const title = document.createElement('strong');
            title.textContent = video.title || 'Untitled video';
            const creator = document.createElement('span');
            creator.textContent = video.creator || 'Unknown creator';
            copy.append(title, creator);

            const check = document.createElement('span');
            check.className = 'multi-watch-picker-check';
            check.innerHTML = '<i class="fas fa-check"></i>';
            check.setAttribute('aria-hidden', 'true');

            card.append(thumbnail, copy, check);
            this.multiWatchPickerGrid.appendChild(card);
        });
    }

    startSelectedMultiWatch() {
        const selectedVideos = [...this.multiWatchSelection.values()];
        if (selectedVideos.length !== this.multiWatchTargetCount) return;

        this.closeMultiWatchPicker();
        this.openWatchPage(selectedVideos[0]);
        this.multiWatchCount = selectedVideos.length;
        this.multiWatchVideos = selectedVideos;
        this.renderMultiWatchPlayers(selectedVideos);
        this.playAllVisibleVideos();
    }

    renderMultiWatchPlayers(videos) {
        if (!this.playerContainer || videos.length < 2) return;

        this.clearPlayerProgressTracking();
        this.playerContainer.innerHTML = '';
        this.playerContainer.classList.add('is-multi-watch');
        this.playerContainer.dataset.multiWatchCount = String(videos.length);
        this.playerContainer.style.setProperty('--multi-watch-count', String(videos.length));
        this.mainPlayer = null;
        this.multiWatchFocusedVideoId = null;
        this.multiWatchFocusMuteState = null;

        const stage = document.createElement('section');
        stage.className = 'multi-watch-stage';
        stage.dataset.multiWatchCount = String(videos.length);
        stage.setAttribute('aria-label', `${videos.length} videos playing together`);

        const grid = document.createElement('div');
        grid.className = 'multi-watch-grid';
        grid.style.setProperty('--multi-watch-secondary-count', String(Math.max(videos.length - 1, 1)));

        videos.forEach((video, index) => {
            const tile = document.createElement('section');
            tile.className = 'multi-watch-tile';
            tile.dataset.multiWatchVideoId = video.id;
            tile.setAttribute('aria-label', `${video.title || 'Video'} player`);

            const focusButton = document.createElement('button');
            focusButton.type = 'button';
            focusButton.className = 'multi-watch-tile-focus-btn';
            focusButton.dataset.multiWatchFocusId = video.id;
            focusButton.setAttribute('aria-label', `Expand ${video.title || 'video'}`);
            focusButton.setAttribute('title', 'Expand video');
            focusButton.innerHTML = '<i class="fas fa-expand"></i>';
            focusButton.addEventListener('click', () => this.toggleMultiWatchTileFocus(stage, video.id));

            const label = document.createElement('p');
            label.className = 'multi-watch-title';
            label.textContent = video.title || 'Untitled video';

            const isDriveVideo = Boolean(this.getGoogleDriveFileId(video.videoUrl));
            const source = isDriveVideo
                ? (this.getGoogleDriveDirectUrl(video.videoUrl) || video.videoUrl)
                : video.videoUrl;
            const player = this.createNativePlayer(video, source, {
                id: `multi-player-${index + 1}`,
                controls: true,
                // Each tile keeps its own playback controls, while fullscreen
                // remains exclusively on the shared multi-watch controller.
                controlsList: 'nodownload nofullscreen noremoteplayback',
                disablePictureInPicture: true,
            });

            if (isDriveVideo) {
                player.addEventListener('error', () => {
                    if (!tile.contains(player)) return;
                    const interval = this.playerProgressIntervals.get(player);
                    if (interval) clearInterval(interval);
                    this.playerProgressIntervals.delete(player);
                    player.remove();
                    tile.prepend(this.createDriveFallback(video));
                }, { once: true });
            }

            ['play', 'pause', 'ended', 'volumechange'].forEach(eventName => {
                player.addEventListener(eventName, () => this.updateMultiWatchController(stage));
            });

            tile.append(player, label, focusButton);
            grid.appendChild(tile);

            if (index === 0) this.mainPlayer = player;
            this.trackPlayerProgress(video, player);
        });

        stage.append(grid, this.createMultiWatchController(stage, videos.length));
        this.playerContainer.appendChild(stage);
        this.updateMultiWatchController(stage);
    }

    createMultiWatchController(stage, videoCount) {
        const controls = document.createElement('div');
        controls.className = 'multi-watch-controller';
        controls.innerHTML = `
            <span class="multi-watch-controller-label"><i class="fas fa-table-cells-large"></i> ${videoCount} videos</span>
            <div class="multi-watch-controller-actions">
                <button type="button" class="multi-watch-control-btn" data-multi-watch-action="play" aria-label="Play all selected videos">
                    <i class="fas fa-play"></i><span>Play all</span>
                </button>
                <button type="button" class="multi-watch-control-btn" data-multi-watch-action="mute" aria-label="Mute all selected videos">
                    <i class="fas fa-volume-high"></i><span>Mute all</span>
                </button>
                <button type="button" class="multi-watch-control-btn multi-watch-fullscreen-btn" data-multi-watch-action="fullscreen" aria-label="Fullscreen multi-watch screen" title="Fullscreen all videos">
                    <i class="fas fa-expand"></i>
                </button>
            </div>
        `;

        controls.addEventListener('click', (event) => {
            const button = event.target.closest('[data-multi-watch-action]');
            if (!button) return;

            const action = button.dataset.multiWatchAction;
            if (action === 'play') this.toggleMultiWatchPlayback(stage);
            if (action === 'mute') this.toggleMultiWatchMute(stage);
            if (action === 'fullscreen') this.toggleMultiWatchFullscreen(stage);
        });

        stage.addEventListener('fullscreenchange', () => this.updateMultiWatchController(stage));
        stage.addEventListener('webkitfullscreenchange', () => this.updateMultiWatchController(stage));
        return controls;
    }

    getMultiWatchPlayers(scope = this.playerContainer) {
        return [...(scope?.querySelectorAll('video') || [])];
    }

    toggleMultiWatchTileFocus(stage, videoId) {
        if (!stage) return;

        const grid = stage.querySelector('.multi-watch-grid');
        const tiles = [...stage.querySelectorAll('.multi-watch-tile')];
        const nextFocusedId = this.multiWatchFocusedVideoId === videoId ? null : videoId;

        if (nextFocusedId) {
            // Preserve the user's sound choices so collapsing the focused view
            // returns the grid to exactly the audio state it had before.
            if (!this.multiWatchFocusMuteState) {
                this.multiWatchFocusMuteState = new Map(
                    this.getMultiWatchPlayers(stage).map(player => [player, player.muted])
                );
            }
            this.getMultiWatchPlayers(stage).forEach(player => {
                const tile = player.closest('.multi-watch-tile');
                player.muted = tile?.dataset.multiWatchVideoId !== videoId;
            });
        } else if (this.multiWatchFocusMuteState) {
            this.multiWatchFocusMuteState.forEach((wasMuted, player) => {
                if (player.isConnected) player.muted = wasMuted;
            });
            this.multiWatchFocusMuteState = null;
        }

        this.multiWatchFocusedVideoId = nextFocusedId;
        grid?.classList.toggle('is-focus-mode', Boolean(nextFocusedId));
        tiles.forEach(tile => {
            const isFocused = tile.dataset.multiWatchVideoId === nextFocusedId;
            tile.classList.toggle('is-focused', isFocused);
            const button = tile.querySelector('[data-multi-watch-focus-id]');
            if (button) {
                button.setAttribute('aria-pressed', String(isFocused));
                button.setAttribute('aria-label', isFocused
                    ? `Return ${tile.getAttribute('aria-label') || 'video'} to grid`
                    : `Expand ${tile.getAttribute('aria-label') || 'video'}`);
                button.setAttribute('title', isFocused ? 'Return to grid' : 'Expand video');
                button.innerHTML = isFocused
                    ? '<i class="fas fa-compress"></i>'
                    : '<i class="fas fa-expand"></i>';
            }
        });
        this.updateMultiWatchController(stage);
    }

    playAllVisibleVideos(scope = this.playerContainer) {
        this.getMultiWatchPlayers(scope).forEach(player => {
            const playAttempt = player.play();
            if (playAttempt?.catch) playAttempt.catch(() => {});
        });
        const stage = scope?.closest?.('.multi-watch-stage') || scope?.querySelector?.('.multi-watch-stage');
        if (stage) this.updateMultiWatchController(stage);
    }

    pauseAllVisibleVideos(scope = this.playerContainer) {
        this.getMultiWatchPlayers(scope).forEach(player => player.pause());
        const stage = scope?.closest?.('.multi-watch-stage') || scope?.querySelector?.('.multi-watch-stage');
        if (stage) this.updateMultiWatchController(stage);
    }

    toggleMultiWatchPlayback(stage) {
        const players = this.getMultiWatchPlayers(stage);
        if (players.some(player => !player.paused && !player.ended)) {
            this.pauseAllVisibleVideos(stage);
        } else {
            this.playAllVisibleVideos(stage);
        }
    }

    toggleMultiWatchMute(stage) {
        const players = this.getMultiWatchPlayers(stage);
        const shouldMute = players.some(player => !player.muted);
        players.forEach(player => { player.muted = shouldMute; });
        this.updateMultiWatchController(stage);
    }

    toggleMultiWatchFullscreen(stage) {
        const isFullscreen = document.fullscreenElement || document.webkitFullscreenElement;
        if (isFullscreen) {
            if (document.exitFullscreen) {
                void document.exitFullscreen();
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
            return;
        }

        if (stage.requestFullscreen) {
            void stage.requestFullscreen();
        } else if (stage.webkitRequestFullscreen) {
            stage.webkitRequestFullscreen();
        }
    }

    updateMultiWatchController(stage) {
        if (!stage) return;

        const players = this.getMultiWatchPlayers(stage);
        const isPlaying = players.some(player => !player.paused && !player.ended);
        const allMuted = players.length > 0 && players.every(player => player.muted);
        const isFullscreen = document.fullscreenElement === stage || document.webkitFullscreenElement === stage;
        const playButton = stage.querySelector('[data-multi-watch-action="play"]');
        const muteButton = stage.querySelector('[data-multi-watch-action="mute"]');
        const fullscreenButton = stage.querySelector('[data-multi-watch-action="fullscreen"]');

        if (playButton) {
            playButton.innerHTML = isPlaying
                ? '<i class="fas fa-pause"></i><span>Pause all</span>'
                : '<i class="fas fa-play"></i><span>Play all</span>';
            playButton.setAttribute('aria-label', isPlaying ? 'Pause all selected videos' : 'Play all selected videos');
        }

        if (muteButton) {
            muteButton.innerHTML = allMuted
                ? '<i class="fas fa-volume-xmark"></i><span>Unmute all</span>'
                : '<i class="fas fa-volume-high"></i><span>Mute all</span>';
            muteButton.setAttribute('aria-label', allMuted ? 'Unmute all selected videos' : 'Mute all selected videos');
        }

        if (fullscreenButton) {
            fullscreenButton.innerHTML = isFullscreen
                ? '<i class="fas fa-compress"></i>'
                : '<i class="fas fa-expand"></i>';
            fullscreenButton.setAttribute('aria-label', isFullscreen ? 'Exit multi-watch fullscreen' : 'Fullscreen multi-watch screen');
        }
    }

    createDriveFallback(video) {
        const fallback = document.createElement('div');
        fallback.className = 'drive-player-fallback';

        const poster = document.createElement('img');
        poster.className = 'drive-fallback-poster';
        if (video.thumbnailUrl) poster.src = normalizeThumbnailUrl(video.thumbnailUrl);
        poster.alt = video.title || 'Video thumbnail';

        const overlay = document.createElement('div');
        overlay.className = 'drive-fallback-overlay';

        const title = document.createElement('div');
        title.className = 'drive-fallback-title';
        title.textContent = 'Google Drive preview is not available here';

        const subtitle = document.createElement('div');
        subtitle.className = 'drive-fallback-subtitle';
        subtitle.textContent = 'Open the video to use the full player controls.';

        const openLink = document.createElement('a');
        openLink.className = 'drive-open-link';
        openLink.href = video.videoUrl;
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        openLink.innerHTML = '<i class="fas fa-play"></i> Open Video';

        overlay.append(title, subtitle, openLink);
        fallback.append(poster, overlay);

        fallback.addEventListener('click', (e) => {
            if (e.target.closest('a')) return;
            window.open(video.videoUrl, '_blank', 'noopener,noreferrer');
        });

        return fallback;
    }

    openModal(video) {
        this.openWatchPage(video);
    }

    closeModal(options) {
        this.closeWatchPage(options);
    }

    showResumePrompt(video, progress) {
        const prompt = document.createElement('div');
        prompt.className = 'resume-prompt';
        prompt.innerHTML = `
            <h3>Continue Watching?</h3>
            <div class="resume-btns">
                <button class="btn-resume">Resume</button>
                <button class="btn-restart">Start Over</button>
            </div>
        `;

        this.playerContainer.appendChild(prompt);

        prompt.querySelector('.btn-resume').addEventListener('click', () => {
            prompt.remove();
            this.mainPlayer.currentTime = progress.timestamp;
            this.startPlayback(video);
        });

        prompt.querySelector('.btn-restart').addEventListener('click', () => {
            prompt.remove();
            this.mainPlayer.currentTime = 0;
            VideoStorage.removeProgress(video.id);
            this.startPlayback(video);
        });
    }

    startPlayback(video, player = this.mainPlayer) {
        if (!player) return;

        const playAttempt = player.play();
        if (playAttempt?.catch) {
            playAttempt.catch(() => {
                // Mobile browsers often require a tap before playback.
            });
        }

        this.trackPlayerProgress(video, player);
    }

    trackPlayerProgress(video, player) {
        if (!video?.id || !player) return;

        const existingInterval = this.playerProgressIntervals.get(player);
        if (existingInterval) clearInterval(existingInterval);

        const interval = setInterval(async () => {
            if (!this.playerContainer?.contains(player)) {
                clearInterval(interval);
                this.playerProgressIntervals.delete(player);
                return;
            }

            if (player.currentTime > 0) {
                const { currentTime, duration } = player;

                if (duration > 0 && (currentTime / duration) >= 0.3) {
                    await this.countVideoView(video);
                }

                if (duration > 0 && (currentTime / duration) >= 0.95) {
                    VideoStorage.removeProgress(video.id);
                    clearInterval(interval);
                    this.playerProgressIntervals.delete(player);
                } else {
                    VideoStorage.saveProgress(video.id, currentTime, duration);
                    if (this.historySyncUnavailable) return;

                    try {
                        await userService.syncHistory(video.id, currentTime, duration);
                        this.historySyncUnavailable = false;
                    } catch {
                        this.historySyncUnavailable = true;
                    }
                }
            }
        }, 5000);

        this.playerProgressIntervals.set(player, interval);
    }

    async countVideoView(video) {
        if (!video?.id || this.viewCountedVideoIds.has(video.id)) return;

        this.viewCountedVideoIds.add(video.id);

        try {
            const result = await videoService.incrementView(video.id);
            const views = Number(result?.views);
            if (!Number.isFinite(views)) return;

            [
                this.activeWatchVideo,
                ...this.videos,
                ...this.filteredVideos,
                ...this.continueWatchingVideos,
            ].forEach(item => {
                if (item?.id === video.id) item.views = views;
            });

            document.getElementById('watch-views').innerHTML = `<i class="fas fa-eye"></i> ${this.formatNumber(views)} views`;
        } catch (error) {
            this.viewCountedVideoIds.delete(video.id);
        }
    }

    shuffleArray(items = []) {
        const list = [...items];
        for (let i = list.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list;
    }

    async getRelatedVideoPool() {
        const pool = new Map();

        [...this.videos, ...this.filteredVideos, ...this.continueWatchingVideos].forEach(video => {
            if (video?.id) pool.set(video.id, video);
        });

        if (pool.size < 24) {
            try {
                const result = await videoService.fetchVideos('All', '', 1, 80);
                (result.videos || []).forEach(video => {
                    if (video?.id) pool.set(video.id, video);
                });
            } catch (error) {
                console.error('Failed to load related video pool:', error);
            }
        }

        return [...pool.values()];
    }

    pickRelatedVideos(currentVideo, pool = [], targetCount = 12) {
        if (!currentVideo?.id) return [];

        const creatorKeys = new Set(
            parseCreators(currentVideo.creator).map(name => getCreatorNameKey(name))
        );

        const candidates = pool.filter(video => video?.id && video.id !== currentVideo.id);
        const creatorMatches = candidates
            .map(video => {
                const sharedCreators = parseCreators(video.creator).filter(name =>
                    creatorKeys.has(getCreatorNameKey(name))
                );
                return { video, sharedCount: sharedCreators.length };
            })
            .filter(entry => entry.sharedCount > 0)
            .sort((a, b) => b.sharedCount - a.sharedCount)
            .map(entry => entry.video);

        const creatorTarget = creatorKeys.size > 0
            ? Math.min(4, Math.max(3, creatorMatches.length), targetCount)
            : 0;

        const selected = creatorMatches.slice(0, creatorTarget);
        const selectedIds = new Set(selected.map(video => video.id));

        const randomPool = this.shuffleArray(
            candidates.filter(video => !selectedIds.has(video.id))
        );

        for (const video of randomPool) {
            if (selected.length >= targetCount) break;
            selected.push(video);
            selectedIds.add(video.id);
        }

        return selected.slice(0, targetCount);
    }

    async renderRelatedVideos(currentVideo) {
        if (!this.relatedGrid) return;

        this.relatedGrid.innerHTML = '';
        for (let i = 0; i < 8; i += 1) {
            this.relatedGrid.appendChild(createSidebarSkeletonCard());
        }

        try {
            const pool = await this.getRelatedVideoPool();
            const related = this.pickRelatedVideos(currentVideo, pool, 12);

            await this.prefetchCreatorAvatars(related);

            this.relatedGrid.innerHTML = '';

            if (related.length === 0) {
                this.relatedGrid.innerHTML = '<p class="watch-related-empty">No related videos yet.</p>';
                return;
            }

            related.forEach(video => {
                const progress = VideoStorage.getProgress(video.id);
                this.relatedGrid.appendChild(createSidebarVideoCard(video, progress, {
                    creatorAvatars: this.getCreatorAvatarsLookup(),
                }));
            });
        } catch (error) {
            console.error('Failed to render related videos:', error);
            this.relatedGrid.innerHTML = '<p class="watch-related-empty">Could not load related videos.</p>';
        }
    }

    openUploadModal(video = null) {
        this.uploadTriggerElement = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        this.uploadModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        this.detectedDurationSource = '';
        this.detectedDurationValue = '';

        if (video) {
            document.getElementById('upload-modal-title').textContent = 'Edit Video';
            this.uploadId.value = video.id;
            this.uploadTitle.value = video.title;
            this.setCreators(video.creator || 'Unknown');
            this.uploadCategory.value = video.category;
            this.uploadThumbnail.value = video.thumbnailUrl;
            this.uploadUrl.value = video.videoUrl;
            this.uploadDuration.value = this.formatDurationDisplay(video.duration) === '--:--'
                ? ''
                : this.formatDurationDisplay(video.duration);
            this.detectedDurationSource = this.uploadUrl.value.trim();
            this.detectedDurationValue = this.uploadDuration.value.trim();
            this.uploadDescription.value = video.description;
        } else {
            document.getElementById('upload-modal-title').textContent = 'Upload Video';
            this.uploadForm.reset();
            this.uploadId.value = '';
            this.uploadDuration.value = '';
            this.setCreators('');
        }

        // Focus the first field after the modal is visible so keyboard users are
        // immediately inside the dialog.
        requestAnimationFrame(() => this.uploadTitle?.focus());
    }

    closeUploadModal() {
        this.uploadModal.classList.add('hidden');
        document.body.style.overflow = '';
        this.uploadTriggerElement?.focus?.();
        this.uploadTriggerElement = null;
    }

    trapUploadModalFocus(e) {
        const focusable = [...this.uploadModal.querySelectorAll(
            'button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )].filter((element) => !element.closest('.hidden') && element.offsetParent !== null);

        if (focusable.length === 0) {
            e.preventDefault();
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }

    async handleUploadSubmit(e) {
        e.preventDefault();
        this.addCreatorFromInput();

        let parsedDuration = this.parseDurationInput(this.uploadDuration.value);
        if (parsedDuration === undefined) {
            showToast('Duration should be like 12:34, 1:02:10, or seconds', 'error');
            return;
        }

        if (parsedDuration === null) {
            parsedDuration = await this.detectUploadDuration({ force: true });
        }

        const videoData = {
            title: this.uploadTitle.value.trim(),
            creator: this.normalizeCreators(this.creatorNames),
            category: this.uploadCategory.value,
            thumbnailUrl: this.uploadThumbnail.value.trim(),
            videoUrl: this.uploadUrl.value.trim(),
            duration: parsedDuration,
            description: this.uploadDescription.value.trim(),
        };

        if (!videoData.title || !videoData.creator || !videoData.thumbnailUrl || !videoData.videoUrl || !videoData.description) {
            showToast('Please fill in all required fields', 'error');
            return;
        }

        try {
            const isEdit = !!this.uploadId.value;

            const savedVideo = isEdit
                ? await videoService.updateVideo(
                    this.uploadId.value,
                    videoData
                )
                : await videoService.saveVideo(videoData);
            showToast(isEdit ? 'Video updated successfully' : 'Video uploaded successfully', 'success');

            this.closeUploadModal();
            await this.refreshCurrentViewAfterVideoSave(savedVideo, { isEdit });
        } catch (error) {
            showToast('Failed to save video', 'error');
        }
    }

    async loadAllDurations() {
        this.backfillMissingDurations(this.videos);
    }

    updateVideoDurationUI(video) {
        const displayDuration = this.formatDurationDisplay(video.duration);
        document.querySelectorAll(`.video-card[data-id="${video.id}"]`).forEach(card => {
            const badge = card.querySelector('.duration-badge');
            if (badge) badge.textContent = displayDuration;

            const overlayMeta = card.querySelector('.overlay-meta');
            if (overlayMeta) {
                overlayMeta.textContent = `${video.category} â€¢ ${displayDuration}`;
            }
        });

        if (this.activeWatchVideo?.id === video.id) {
            document.getElementById('watch-duration').innerHTML = `<i class="fas fa-clock"></i> ${displayDuration}`;
        }
    }
    updateAuthUI() {
        if (!this.user) {
            this.userAuthContainer.innerHTML = '';
        } else {
            this.userAuthContainer.innerHTML = `
                <div class="user-profile-menu">
                    <button id="auth-user-btn" class="nav-btn user-btn">
                        <i class="fas fa-user-circle"></i> ${this.user.name}
                    </button>
                    <div class="user-dropdown hidden">
                        <a href="#" id="auth-logout-btn" class="dropdown-item">
                            <i class="fas fa-sign-out-alt"></i> Logout
                        </a>
                    </div>
                </div>
            `;
            // Add hover listener for dropdown
            const profileMenu = this.userAuthContainer.querySelector('.user-profile-menu');
            const dropdown = this.userAuthContainer.querySelector('.user-dropdown');
            profileMenu.onmouseenter = () => dropdown.classList.remove('hidden');
            profileMenu.onmouseleave = () => dropdown.classList.add('hidden');
        }
    }

    openLoginModal() {
        this.closeAuthModal();
        this.loginModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    }

    openRegisterModal() {
        this.closeAuthModal();
        this.registerModal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    }

    closeAuthModal() {
        this.loginModal.classList.add('hidden');
        this.registerModal.classList.add('hidden');
        document.body.style.overflow = '';
    }

    async handleHomeLoginSubmit(e) {
        e.preventDefault();
        const email = document.getElementById('home-login-email').value;
        const password = document.getElementById('home-login-password').value;

        try {
            const data = await authService.login(email, password);
            this.user = data.user;
            this.updateAuthUI();
            showToast('Welcome back!', 'success');
            await this.enterAppAfterAuth();
        } catch (error) {
            showToast(error.message || 'Login failed', 'error');
        }
    }

    async handleHomeRegisterSubmit(e) {
        e.preventDefault();
        const name = document.getElementById('home-reg-name').value;
        const email = document.getElementById('home-reg-email').value;
        const password = document.getElementById('home-reg-password').value;

        try {
            const data = await authService.register(email, password, name);
            this.user = data.user;
            this.updateAuthUI();
            showToast('Account created successfully!', 'success');
            await this.enterAppAfterAuth();
        } catch (error) {
            showToast(error.message || 'Registration failed', 'error');
        }
    }

    async handleLoginSubmit(e) {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;

        try {
            const data = await authService.login(email, password);
            this.user = data.user;
            this.updateAuthUI();
            this.closeAuthModal();
            showToast('Welcome back!', 'success');
            await this.loadInitialData();
            await this.prepareCreatorAvatarsAndRender();
            if (this.currentView === 'creator') this.renderCreatorProfile();
        } catch (error) {
            showToast(error.message || 'Login failed', 'error');
        }
    }

    async handleRegisterSubmit(e) {
        e.preventDefault();
        const name = document.getElementById('reg-name').value;
        const email = document.getElementById('reg-email').value;
        const password = document.getElementById('reg-password').value;

        try {
            const data = await authService.register(email, password, name);
            this.user = data.user;
            this.updateAuthUI();
            this.closeAuthModal();
            showToast('Account created successfully!', 'success');
            await this.loadInitialData();
            await this.prepareCreatorAvatarsAndRender();
            if (this.currentView === 'creator') this.renderCreatorProfile();
        } catch (error) {
            showToast(error.message || 'Registration failed', 'error');
        }
    }

    handleLogout() {
        authService.logout();
        this.user = null;
        this.favoriteIds = new Set();
        this.continueWatchingVideos = [];
        this.updateAuthUI();
        showToast('Logged out successfully', 'success');
        this.currentView = 'explore';
        this.closeWatchPage({ restoreBrowse: false });
        this.closeContinueAllModal();
        this.closeAvatarPanel();
        this.handleAuthRouting();
    }
}

const app = new StreamX();
window.StreamX = StreamX;
window.app = app;
