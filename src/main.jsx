
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Bookmark,
  FolderOpen,
  Home,
  NotebookPen,
  Play,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Youtube,
  X,
  Download,
  Check,
  Clapperboard,
  HardDrive,
  Sparkles,
  ChevronRight,
  Shield,
  LibraryBig,
  PanelRight,
  Import,
  Tv
} from 'lucide-react';
import './style.css';
import './premium.css';

import { createPlatformApi } from './platform/index.js';
import { appendTimestamp, normalizeFocusSettings, filterVideosForFocus, shouldShowRecommendations, getDisplayVideoTitle, isUserCancelledPicker } from './lib/playback-utils.mjs';

const api = createPlatformApi();

function formatEta(value) {
  const seconds = Math.max(0, Math.ceil(Number(value) || 0));
  if (seconds < 60) return seconds + 's';
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes + 'm ' + remainder + 's';
}

function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (!bytes) return 'Unavailable';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return (bytes / Math.pow(1024, index)).toFixed(index > 1 ? 1 : 0) + ' ' + units[index];
}

function App() {
  const [page, setPage] = useState(window.localTube ? 'local' : 'home');
  const [history, setHistory] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [videos, setVideos] = useState([]);
  const [channels, setChannels] = useState([]);
  const [activeChannel, setActiveChannel] = useState('');
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [bookmarksOnly, setBookmarksOnly] = useState(false);
  const [sortBy, setSortBy] = useState('recent');

  const [channelUrl, setChannelUrl] = useState('');
  const [apiKey, setApiKey] = useState(
    localStorage.getItem('lt_api_key') || ''
  );
  const [channelBusy, setChannelBusy] = useState(false);

  const [notes, setNotes] = useState('');
  const [notesPath, setNotesPath] = useState('');
  const [notesReadyForVideo, setNotesReadyForVideo] = useState(null);
  const [tags, setTags] = useState('');
  const [message, setMessage] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [focusSettings, setFocusSettings] = useState({ enabled: true, hideYouTube: true, hideRecommendations: true, hideShorts: true });
  const [settingsReady, setSettingsReady] = useState(false);
  const [showEnhancement, setShowEnhancement] = useState(false);
  const [enhancementInfo, setEnhancementInfo] = useState(null);
  const [enhancementResolution, setEnhancementResolution] = useState('1080p');
  const [enhancementDenoise, setEnhancementDenoise] = useState(false);
  const [enhancementSharpen, setEnhancementSharpen] = useState(true);
  const [enhancementBusy, setEnhancementBusy] = useState(false);
  const [enhancementProgress, setEnhancementProgress] = useState(0);
  const [enhancementEta, setEnhancementEta] = useState(null);

  // Open a video in the dedicated LocalTube player window.
  async function openVideo(video) {
    if (!video) return;

    try {
      setSelected(video);
      setMessage(`Opening "${video.title}"...`);

      console.log('[LocalTube] Opening video:', {
        id: video.id,
        title: video.title,
        isLocal: video.isLocal,
        youtube_id: video.youtube_id,
        file_path: video.file_path
      });

      if (!api?.openPlayer) {
        throw new Error(
          'Player service is unavailable. Check electron/preload.cjs.'
        );
      }

      const result = await api.openPlayer(video.id);

      console.log('[LocalTube] Player response:', result);

      setMessage(`Player opened: ${video.title}`);
    } catch (error) {
      console.error('[LocalTube] Playback failed:', error);
      setMessage(`Playback failed: ${error.message || error}`);
    }
  }

  async function loadLocal() {
    const rows = await api.listVideos({
      type: 'local',
      query,
      bookmarkedOnly: bookmarksOnly
    });

    setVideos(rows);
    return rows;
  }

  async function loadChannels() {
    const rows = await api.listChannels();
    setChannels(rows);
    return rows;
  }

  async function loadChannelVideos(channelId = activeChannel) {
    if (!channelId) {
      setVideos([]);
      return [];
    }

    const rows = await api.listVideos({
      type: 'youtube',
      channelId,
      query,
      bookmarkedOnly: bookmarksOnly
    });

    setVideos(rows);
    return rows;
  }

  async function refresh() {
    if (page === 'local' || page === 'home' || page === 'focus') {
      await loadLocal();

      if (typeof api.getHistory === 'function') {
        try {
          setHistory(await api.getHistory(20));
        } catch (error) {
          console.warn('[LocalTube] History unavailable:', error);
        }
      }

      if (typeof api.getRecommendations === 'function') {
        try {
          setRecommendations(await api.getRecommendations(20));
        } catch (error) {
          console.warn('[LocalTube] Recommendations unavailable:', error);
        }
      }
    } else if (page === 'channels' || page === 'channel-import') {
      await loadChannels();
      if (page === 'channels' && activeChannel) {
        await loadChannelVideos(activeChannel);
      } else {
        setVideos([]);
      }
    } else if (page === 'bookmarks') {
      const rows = await api.listVideos({
        type: 'all',
        query,
        bookmarkedOnly: true
      });

      setVideos(rows);
    }
  }

  useEffect(() => {
    refresh().catch(error => {
      console.error('[LocalTube] Refresh failed:', error);
      setMessage(error.message);
    });
  }, [page, query, bookmarksOnly, activeChannel]);

  // Restore distraction controls. Desktop persists these in SQLite;
  // Android/browser fallback uses local preferences without changing the library DB.
  useEffect(() => {
    let alive = true;
    async function restoreFocusSettings() {
      try {
        let saved = {};
        if (typeof api.getFocusSettings === 'function') {
          saved = await api.getFocusSettings();
        } else {
          try { saved = JSON.parse(localStorage.getItem('lt_focus_settings') || '{}'); } catch { saved = {}; }
        }
        if (alive) {
          setFocusSettings(normalizeFocusSettings({ ...focusSettings, ...saved }));
          setSettingsReady(true);
        }
      } catch (error) {
        console.warn('[LocalTube] Focus settings restore failed:', error);
        if (alive) setSettingsReady(true);
      }
    }
    restoreFocusSettings();
    return () => { alive = false; };
  }, []);

  async function updateFocusSetting(key, value) {
    const next = { ...focusSettings, [key]: value };
    setFocusSettings(next);
    try {
      if (typeof api.saveFocusSettings === 'function') {
        await api.saveFocusSettings({ [key]: value });
      } else {
        localStorage.setItem('lt_focus_settings', JSON.stringify(next));
      }
      setMessage('Focus preferences saved.');
    } catch (error) {
      setMessage(`Could not save focus preferences: ${error.message || error}`);
    }
  }

  // Receive playback timestamps from the separate Electron player window.
  useEffect(() => {
    if (!selected || typeof api.onPlayerTime !== 'function') return undefined;

    const unsubscribe = api.onPlayerTime(payload => {
      if (Number(payload?.videoId) === Number(selected.id)) {
        setPlaybackTime(Math.max(0, Number(payload.positionSeconds) || 0));
      }
    });

    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [selected?.id]);

  // Refresh Continue Watching when the separate player closes or saves history.
  useEffect(() => {
    if (typeof api.onHistoryUpdated !== 'function') return undefined;

    const unsubscribe = api.onHistoryUpdated(() => {
      if (typeof api.getHistory === 'function') {
        api.getHistory(20).then(setHistory).catch(error => {
          console.warn('[LocalTube] History refresh failed:', error);
        });
      }
    });

    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, []);

  useEffect(() => {
    if (typeof api.onEnhancementProgress !== 'function') return undefined;
    const unsubscribe = api.onEnhancementProgress(payload => {
      setEnhancementProgress(Math.max(0, Math.min(100, Number(payload?.progress) || 0)));
      setEnhancementEta(payload?.etaSeconds == null ? null : (Number.isFinite(Number(payload.etaSeconds)) ? Number(payload.etaSeconds) : null));
    });
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, []);

  async function openEnhancement() {
    if (!selected || !selected.isLocal || typeof api.inspectEnhancement !== 'function') return;
    setShowEnhancement(true);
    setEnhancementInfo(null);
    setEnhancementProgress(0);
    setEnhancementEta(null);
    setEnhancementBusy(false);
    try {
      setEnhancementInfo(await api.inspectEnhancement(selected.id));
    } catch (error) {
      setShowEnhancement(false);
      setMessage(error.message || 'Could not inspect this video. Ensure FFmpeg and FFprobe are installed.');
    }
  }

  async function startVideoEnhancement() {
    if (!selected || enhancementBusy) return;
    setEnhancementBusy(true);
    setEnhancementProgress(0);
    setEnhancementEta(null);
    try {
      const result = await api.startEnhancement({
        videoId: selected.id,
        resolution: enhancementResolution,
        denoise: enhancementDenoise,
        sharpen: enhancementSharpen
      });
      if (!result?.success) throw new Error('The enhancement process did not complete.');
      const rows = await api.listVideos({ type: 'local' });
      setVideos(rows);
      setSelected(result.video);
      setShowEnhancement(false);
      setMessage('Enhanced copy added to My Library. Your original video remains unchanged.');
    } catch (error) {
      setMessage(error.message || 'Video enhancement failed.');
    } finally {
      setEnhancementBusy(false);
    }
  }

  async function cancelVideoEnhancement() {
    if (!selected || !enhancementBusy) return;
    try {
      await api.cancelEnhancement(selected.id);
      setMessage('Enhancement cancellation requested. The original video is untouched.');
    } catch (error) {
      setMessage(error.message || 'Could not cancel enhancement.');
    }
  }

  useEffect(() => {
    if (typeof api.onThumbnailUpdated !== 'function') return undefined;
    const unsubscribe = api.onThumbnailUpdated(() => {
      refresh().catch(error => console.warn('[LocalTube] Thumbnail refresh failed:', error));
    });
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [page, query, bookmarksOnly, activeChannel]);

  // Load notes and tags whenever the selected video changes.
  // Mark notes as ready only after the correct video's content has loaded;
  // this prevents the previous video's text being autosaved to a new video.
  useEffect(() => {
    let alive = true;
    setNotesReadyForVideo(null);

    async function loadSelectedDetails() {
      if (!selected) {
        setNotes('');
        setNotesPath('');
        setTags('');
        return;
      }

      try {
        const path = await api.loadNotesPath(selected.id);
        if (!alive) return;

        setNotesPath(path || '');

        let content = '';
        if (typeof api.loadNotesDraft === 'function') {
          content = await api.loadNotesDraft(selected.id);
        } else if (path) {
          content = await api.readNotes(path);
        }

        if (!alive) return;

        setNotes(content || '');
        setTags(selected.tags || '');
        setNotesReadyForVideo(selected.id);
      } catch (error) {
        if (alive) {
          console.error('[LocalTube] Notes loading failed:', error);
          setMessage(error.message);
        }
      }
    }

    loadSelectedDetails();

    return () => {
      alive = false;
    };
  }, [selected?.id]);

  // Automatically persist edits after a short pause. Desktop writes its
  // recovery draft and any existing TXT file; Android writes to SQLite.
  useEffect(() => {
    if (!selected || notesReadyForVideo !== selected.id) return undefined;

    const videoId = selected.id;
    const title = selected.title;
    const content = notes;

    const timer = setTimeout(async () => {
      try {
        await persistNotesDraft(videoId, title, content);
      } catch (error) {
        console.error('[LocalTube] Notes autosave failed:', error);
        setMessage(`Notes autosave failed: ${error.message || error}`);
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [selected?.id, selected?.title, notes, notesReadyForVideo]);

  async function importLocalFiles() {
    try {
      setMessage('Opening video file picker...');

      const result = await api.importFiles();

      if (result?.cancelled || result?.canceled) {
        setMessage('');
        return;
      }
      if (!result || typeof result.addedCount !== 'number') {
        throw new Error('Unexpected response from local import service.');
      }

      setPage('local');
      setActiveChannel('');
      setSelected(null);

      const importedVideos = await api.listVideos({
        type: 'local',
        query,
        bookmarkedOnly: bookmarksOnly
      });

      setVideos(importedVideos);

      const importSummary = `${result.addedCount} added, ${Number(result.skippedCount) || 0} skipped.`;
      const importErrors = Array.isArray(result.errors) && result.errors.length
        ? ` ${result.errors.length} file(s) failed: ${result.errors.slice(0, 3).join(' | ')}`
        : '';
      setMessage(`Import finished: ${importSummary}${importErrors}`);
    } catch (error) {
      if (isUserCancelledPicker(error)) {
        setMessage('');
        return;
      }
      console.error('[LocalTube] Local import failed:', error);
      setMessage(`Import failed: ${error.message || error}`);
    }
  }

  async function importChannel(event) {
    event.preventDefault();

    if (channelBusy) return;

    setChannelBusy(true);
    setMessage('');

    try {
      localStorage.setItem('lt_api_key', apiKey);

      const result = await api.fetchChannel({
        channelUrl,
        apiKey
      });

      setActiveChannel(result.channelId);
      setPage('channels');
      setSelected(null);
      setChannelUrl('');

      await loadChannels();
      await loadChannelVideos(result.channelId);

      setMessage(
        `${result.addedCount} new videos added from ${result.channelTitle}.`
      );
    } catch (error) {
      console.error('[LocalTube] Channel import failed:', error);
      setMessage(error.message || 'Channel import failed.');
    } finally {
      setChannelBusy(false);
    }
  }

  async function selectChannel(channelId) {
    setActiveChannel(channelId);
    setSelected(null);

    try {
      const rows = await api.listVideos({
        type: 'youtube',
        channelId,
        query,
        bookmarkedOnly: bookmarksOnly
      });

      setVideos(rows);
    } catch (error) {
      console.error('[LocalTube] Channel loading failed:', error);
      setMessage(error.message);
    }
  }

  async function toggleBookmark(video) {
    try {
      await api.toggleBookmark(video.id);

      if (selected?.id === video.id) {
        setSelected(old => ({
          ...old,
          bookmarked: !old.bookmarked
        }));
      }

      await refresh();
    } catch (error) {
      setMessage(`Bookmark failed: ${error.message}`);
    }
  }

  async function saveTags() {
    if (!selected) return;

    try {
      await api.updateTags({
        id: selected.id,
        tags
      });
      setSelected(current => current ? { ...current, tags } : current);

      setMessage('Tags saved successfully.');
      await refresh();
    } catch (error) {
      setMessage(`Could not save tags: ${error.message}`);
    }
  }

  async function persistNotesDraft(videoId, title, content) {
    const payload = { videoId, title, content };
    if (typeof api.autoSaveNotes === 'function') {
      return api.autoSaveNotes(payload);
    }
    return api.saveNotes(payload);
  }

  async function saveNotes() {
    if (!selected) return;

    try {
      const exportPayload = { videoId: selected.id, title: selected.title, content: notes };
      const result = typeof api.exportNotes === 'function'
        ? await api.exportNotes(exportPayload)
        : await api.saveNotes(exportPayload);

      if (!result.canceled) {
        setNotesPath(result.fileName || result.filePath);
        setMessage('Notes exported successfully.');
      }
    } catch (error) {
      setMessage(`Could not save notes: ${error.message}`);
    }
  }

  function addTimestamp() {
    if (!selected) return;

    const totalSeconds = Math.max(0, Math.floor(playbackTime));
    const timestamp = appendTimestamp('', totalSeconds).trim();
    setNotes(current => appendTimestamp(current, totalSeconds));
    setMessage(`Timestamp ${timestamp} inserted.`);
  }

  const selectedChannel = channels.find(
    channel => channel.channelId === activeChannel
  );

  const visibleVideos = filterVideosForFocus(videos, focusSettings);
  const sortedVisibleVideos = useMemo(() => {
    const rows = [...visibleVideos];
    if (sortBy === 'name-asc') {
      rows.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }));
    } else if (sortBy === 'name-desc') {
      rows.sort((a, b) => String(b.title || '').localeCompare(String(a.title || ''), undefined, { sensitivity: 'base' }));
    } else if (sortBy === 'duration') {
      rows.sort((a, b) =>
        Number(b.media_duration_seconds || b.durationSeconds || b.duration_seconds || 0) -
        Number(a.media_duration_seconds || a.durationSeconds || a.duration_seconds || 0)
      );
    } else {
      rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }
    return rows;
  }, [visibleVideos, sortBy]);
  const visibleHistory = filterVideosForFocus(history, focusSettings);
  const visibleRecommendations = filterVideosForFocus(recommendations, focusSettings);
  const showRecommendations = shouldShowRecommendations(focusSettings);
  const featuredVideo = (showRecommendations ? visibleRecommendations[0] : null) || visibleHistory[0] || visibleVideos[0] || null;

  const localCount = useMemo(
    () => videos.filter(video => video.isLocal).length,
    [videos]
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon"><Play size={22} fill="currentColor" strokeWidth={1.8} /></div>
          <div className="brand-wordmark">
            <strong>LOCAL<span>TUBE</span></strong>
            <small>YOUR PRIVATE STREAMING SPACE</small>
          </div>
        </div>

        <div className="nav-label">DISCOVER</div>
        <button
          className={`nav-item ${page === 'home' ? 'active' : ''}`}
          onClick={() => {
            setPage('home');
            setActiveChannel('');
            setSelected(null);
            setBookmarksOnly(false);
          }}
        >
          <Sparkles size={18} />
          Home
        </button>

        <button
          className={`nav-item ${page === 'local' ? 'active' : ''}`}
          onClick={() => {
            setPage('local');
            setActiveChannel('');
            setSelected(null);
            setBookmarksOnly(false);
          }}
        >
          <LibraryBig size={18} />
          My Library
        </button>

        <button
          className={`nav-item ${page === 'channel-import' ? 'active' : ''}`}
          onClick={() => {
            setPage('channel-import');
            setSelected(null);
            setBookmarksOnly(false);
          }}
        >
          <Import size={18} />
          Import Channel
        </button>

        <button
          className={`nav-item ${page === 'channels' ? 'active' : ''}`}
          onClick={() => {
            setPage('channels');
            setSelected(null);
            setBookmarksOnly(false);
            setActiveChannel('');
          }}
        >
          <Tv size={18} />
          Imported Channels
          <span>{channels.length}</span>
        </button>

        <button
          className={`nav-item ${page === 'bookmarks' ? 'active' : ''}`}
          onClick={() => {
            setPage('bookmarks');
            setSelected(null);
            setBookmarksOnly(true);
          }}
        >
          <Bookmark size={18} />
          My List
        </button>

        <button
          className={`nav-item ${page === 'focus' ? 'active' : ''}`}
          onClick={() => {
            setPage('focus');
            setActiveChannel('');
            setSelected(null);
            setBookmarksOnly(false);
          }}
        >
          <ShieldCheck size={18} />
          Focus Space
        </button>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <div className="privacy-card-icon"><Shield size={17} /></div>
            <strong>Your space. Your rules.</strong>
            <p>Private by design. Your videos and notes stay under your control.</p>
            <span className="privacy-status"><i /> LOCAL STORAGE ACTIVE</span>
          </div>

          <button
            className="nav-item"
            onClick={() => setShowSettings(true)}
          >
            <Settings size={18} />
            Settings
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <div className="eyebrow">YOUR PRIVATE ENTERTAINMENT SPACE</div>
            <h1>
              {page === 'home' ? 'Home' :
                page === 'focus' ? 'Focus space' :
                page === 'local' ? 'My videos' :
                page === 'channel-import' ? 'Import a channel' :
                page === 'channels' ? 'Imported channels' : 'My list'}
            </h1>
          </div>

          <div className="top-actions">
            <div className="searchbox">
              <Search size={17} />

              <input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Search this library..."
              />

              {query && (
                <button onClick={() => setQuery('')}>
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="topbar-right">
              <div className="privacy-pill"><ShieldCheck size={14} /> PRIVATE LIBRARY</div>
              <button className="topbar-settings" onClick={() => setShowSettings(true)} aria-label="Open settings" title="Settings">
                <Settings size={17} />
              </button>
              <button className="primary-btn" onClick={importLocalFiles}>
                <Plus size={17} /> Import videos
              </button>
            </div>
          </div>
        </header>

        {message && (
          <div className="message" role="status">
            {message}
            <button onClick={() => setMessage('')}>
              <X size={15} />
            </button>
          </div>
        )}

        {page === 'home' && (
          <section className="library-section mobile-home-page">
            <div
              className={`mobile-hero ${featuredVideo ? 'has-featured-video' : ''}`}
              style={featuredVideo?.thumbnail_url ? {
                backgroundImage: `linear-gradient(90deg,rgba(5,8,16,.98) 0%,rgba(5,8,16,.78) 46%,rgba(5,8,16,.2) 100%),linear-gradient(0deg,#080b12 0%,transparent 58%),url("${featuredVideo.thumbnail_url}")`
              } : undefined}
            >
              <div className="hero-topline">
                <span className="hero-kicker"><Sparkles size={13} /> CURATED FOR YOUR SPACE</span>
                <span className="hero-private"><ShieldCheck size={13} /> PRIVATE LIBRARY</span>
              </div>
              <div className="mobile-hero-copy">
                <span className="eyebrow">{featuredVideo ? 'PICK UP WHERE YOU LEFT OFF' : 'WELCOME TO YOUR PRIVATE CINEMA'}</span>
                <h2>{featuredVideo ? getDisplayVideoTitle(featuredVideo) : <>Your videos.<br />Your world.</>}</h2>
                <p>{featuredVideo ? (featuredVideo.channel_title || 'Continue from your personal collection') : 'A beautiful home for the videos you choose to keep. No endless feeds. Just what matters to you.'}</p>
                <div className="hero-actions">
                  {featuredVideo && (
                    <button className="primary-btn hero-play" onClick={() => openVideo(featuredVideo)}>
                      <Play size={17} fill="currentColor" /> {visibleHistory.some(item => item.id === featuredVideo.id) ? 'Continue watching' : 'Play featured'}
                    </button>
                  )}
                  <button className="outline-btn hero-add" onClick={importLocalFiles}>
                    <Plus size={17} /> Add to library
                  </button>
                </div>
                <div className="hero-metrics">
                  <div><strong>{localCount}</strong><span>VIDEOS IN LIBRARY</span></div>
                  <i />
                  <div><strong>{visibleHistory.length}</strong><span>IN PROGRESS</span></div>
                  <i />
                  <div><strong>{channels.length}</strong><span>CHANNELS</span></div>
                </div>
              </div>
              <div className="hero-side-mark"><Clapperboard size={88} strokeWidth={1} /><span>YOUR PRIVATE CINEMA</span></div>
            </div>

            <div className="section-head">
              <div>
                <h2><span className="shelf-accent">01</span> Continue watching</h2>
                <p>Pick up where you left off.</p>
              </div>
            </div>

            {visibleHistory.length > 0 ? (
              <VideoGrid videos={visibleHistory} selected={selected}
                onSelect={setSelected} onPlay={openVideo} />
            ) : (
              <p className="mobile-hint">Your recently watched videos will appear here.</p>
            )}

            {showRecommendations && (
              <>
                <div className="section-head mobile-shelf-heading">
                  <div>
                    <h2><span className="shelf-accent">02</span> Handpicked for you</h2>
                    <p>Discover something worth your time from your own collection.</p>
                  </div>
                </div>

                {(visibleRecommendations.length ? visibleRecommendations : visibleVideos).length > 0 ? (
                  <VideoGrid
                    videos={(visibleRecommendations.length ? visibleRecommendations : visibleVideos).slice(0, 8)}
                    selected={selected}
                    onSelect={setSelected}
                    onPlay={openVideo}
                  />
                ) : (
                  <p className="mobile-hint">Import videos to build your collection.</p>
                )}
              </>
            )}

            <div className="section-head mobile-shelf-heading">
              <div>
                <h2><span className="shelf-accent">03</span> Recently added</h2>
                <p>Fresh additions to your personal library.</p>
              </div>
            </div>

            {videos.length > 0 ? (
              <VideoGrid videos={visibleVideos.slice(0, 8)} selected={selected}
                onSelect={setSelected} onPlay={openVideo} />
            ) : (
              <p className="mobile-hint">No videos have been imported yet.</p>
            )}
          </section>
        )}

        {page === 'focus' && (
          <section className="library-section focus-page">
            <div className="focus-banner">
              <span className="eyebrow">DISTRACTION-REDUCED MODE</span>
              <h2>Make time for what matters.</h2>
              <p>Choose a video from your own library. No public feed or Shorts discovery.</p>
            </div>

            <div className="section-head">
              <div>
                <h2>Your focus library</h2>
                <p>{visibleVideos.length} videos in your local catalogue.</p>
              </div>
            </div>

            {videos.length > 0 ? (
              <VideoGrid videos={visibleVideos} selected={selected}
                onSelect={setSelected} onPlay={openVideo} />
            ) : (
              <p className="mobile-hint">Import local videos to build your focus library.</p>
            )}

            {selected && (
              <div className="focus-selected">
                <strong>Selected for focus</strong>
                <span>{selected.title}</span>
                <button className="primary-btn" onClick={() => openVideo(selected)}>
                  <Play size={16} fill="currentColor" /> Play again
                </button>
              </div>
            )}
          </section>
        )}
        {page === 'channel-import' && (
          <section className="channel-page channel-import-page">
            <div className="channel-intro">
              <span className="eyebrow">YOUTUBE CATALOGUE</span>
              <h2>Bring your favourite channels into LocalTube.</h2>
              <p>Import public video details from a channel. Your videos stay grouped by channel, separate from local files.</p>
            </div>
            <form className="channel-form panel" onSubmit={importChannel}>
              <div className="form-step"><span>01</span><div><strong>Channel details</strong><small>Paste a channel URL, channel ID or @handle</small></div></div>
              <label>YOUTUBE CHANNEL</label>
              <input value={channelUrl} onChange={event => setChannelUrl(event.target.value)} placeholder="youtube.com/@GoogleDevelopers" required />
              <label>YOUTUBE DATA API KEY</label>
              <input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="Paste your API key" required />
              <p className="hint">LocalTube imports public catalogue information and thumbnails. It does not download YouTube video files. Up to 250 recent uploads are checked per import.</p>
              <div className="channel-form-actions">
                <button className="primary-btn" disabled={channelBusy}><Download size={17} />{channelBusy ? 'Importing channel…' : 'Import channel'}</button>
                <button type="button" className="secondary-btn" onClick={() => setPage('channels')}>View imported channels <ChevronRight size={16} /></button>
              </div>
            </form>
            <div className="import-footnote"><ShieldCheck size={16} /> Your channel catalogue is stored in your LocalTube library on this device.</div>
          </section>
        )}

        {page === 'channels' && (
          <section className="channel-page imported-channels-page">
            <div className="channel-page-heading">
              <div><span className="eyebrow">YOUR YOUTUBE COLLECTION</span><h2>Imported channels</h2><p>Each channel has its own catalogue. Local video files remain in My Videos.</p></div>
              <button className="primary-btn" onClick={() => setPage('channel-import')}><Plus size={16} /> Import channel</button>
            </div>
            {channels.length === 0 ? (
              <div className="channel-empty panel"><div className="channel-empty-icon"><Youtube size={28} /></div><h3>No channels imported yet</h3><p>Start by adding a channel. Its catalogue will appear here, separate from your local videos.</p><button className="primary-btn" onClick={() => setPage('channel-import')}><Plus size={16} /> Import your first channel</button></div>
            ) : (
              <div className="channel-layout">
                <section className="channel-list panel">
                  <div className="channel-list-heading"><h3>CHANNELS</h3><span>{channels.length} imported</span></div>
                  {channels.map(channel => (
                    <button key={channel.channelId} className={`channel-row ${activeChannel === channel.channelId ? 'active' : ''}`} onClick={() => selectChannel(channel.channelId)}>
                      <span className="channel-avatar"><Youtube size={19} /></span>
                      <span><strong>{channel.channelTitle}</strong><small>{channel.videoCount} videos in catalogue</small></span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </section>
                <section className="channel-videos">
                  <div className="section-head"><div><h2>{selectedChannel ? selectedChannel.channelTitle : 'Choose a channel'}</h2><p>{selectedChannel ? `${videos.length} catalogue videos` : 'Select a channel to browse its videos.'}</p></div></div>
                  {selectedChannel ? <VideoGrid videos={videos} selected={selected} onSelect={setSelected} onPlay={openVideo} /> : <div className="channel-select-prompt"><Tv size={26} /><span>Select a channel to view its catalogue.</span></div>}
                </section>
              </div>
            )}
          </section>
        )}

        {page === 'local' && (
          <section className="library-section">
            <div className="section-head library-toolbar">
              <div>
                <h2>Your local video files</h2>
                <p>{videos.length} saved videos · {localCount} local files</p>
              </div>
              <select className="sort-select" value={sortBy} onChange={event => setSortBy(event.target.value)} aria-label="Sort local videos">
                <option value="recent">Recently added</option>
                <option value="name-asc">Name A–Z</option>
                <option value="name-desc">Name Z–A</option>
                <option value="duration">Longest first</option>
              </select>
            </div>

            {videos.length === 0 ? (
              <div className="empty-state">
                <FolderOpen size={32} />
                <h3>No local videos yet</h3>
                <p>
                  Import video files from your computer to build your library.
                </p>

                <button
                  className="primary-btn"
                  onClick={importLocalFiles}
                >
                  <Plus size={17} />
                  Import videos
                </button>
              </div>
            ) : (
              <VideoGrid
                videos={sortedVisibleVideos}
                selected={selected}
                onSelect={setSelected}
                onPlay={openVideo}
              />
            )}
          </section>
        )}

        {page === 'bookmarks' && (
          <section className="library-section">
            <div className="section-head library-toolbar">
              <div>
                <h2>Bookmarked videos</h2>
                <p>Your saved videos from both libraries.</p>
              </div>
              <select className="sort-select" value={sortBy} onChange={event => setSortBy(event.target.value)} aria-label="Sort saved videos">
                <option value="recent">Recently added</option>
                <option value="name-asc">Name A–Z</option>
                <option value="name-desc">Name Z–A</option>
                <option value="duration">Longest first</option>
              </select>
            </div>

            <VideoGrid
              videos={sortedVisibleVideos}
              selected={selected}
              onSelect={setSelected}
              onPlay={openVideo}
            />
          </section>
        )}

        <aside className="detail-panel">
          {selected ? (
            <>
              <div className="player-heading">
                <div>
                  <span className="eyebrow"><PanelRight size={12} /> NOW IN YOUR STUDIO</span>
                  <h2>{getDisplayVideoTitle(selected)}</h2>
                  <p>{selected.channel_title}</p>
                </div>

                <button
                  className={`icon-btn ${
                    selected.bookmarked ? 'bookmarked' : ''
                  }`}
                  onClick={() => toggleBookmark(selected)}
                  title="Toggle bookmark"
                >
                  <Bookmark
                    size={19}
                    fill={
                      selected.bookmarked ? 'currentColor' : 'none'
                    }
                  />
                </button>

                <button
                  className="primary-btn compact"
                  onClick={() => openVideo(selected)}
                >
                  <Play size={16} />
                  Open player
                </button>
                {selected.isLocal && window.localTube && (
                  <button className="subtle-btn compact" onClick={openEnhancement}>
                    <Sparkles size={15} /> Enhance copy
                  </button>
                )}
              </div>

              <div className="player-frame premium-preview">
                {selected.thumbnail_url && <img className="preview-image" src={selected.thumbnail_url} alt="" />}
                <div className="preview-shade" />
                <div className="preview-topline"><span>{selected.isLocal ? 'LOCAL COLLECTION' : 'CHANNEL VAULT'}</span><span><ShieldCheck size={12} /> PRIVATE SESSION</span></div>
                <div className="preview-center">
                  <button className="preview-play" onClick={() => openVideo(selected)} aria-label="Open selected video"><Play size={25} fill="currentColor" /></button>
                  <strong>{selected.title}</strong>
                  <p>{selected.isLocal ? 'Ready in your local library' : 'Ready to watch from your imported channel'}</p>
                  <button className="preview-open" onClick={() => openVideo(selected)}>Open player <ChevronRight size={15} /></button>
                </div>
                <div className="preview-bottomline"><span><HardDrive size={12} /> {selected.isLocal ? 'ON THIS DEVICE' : 'YOUTUBE EMBED'}</span><span>LOCALTUBE PLAYER</span></div>
              </div>

              <div className="detail-tabs">
                <span className="tab-active">
                  <NotebookPen size={15} />
                  WATCH NOTES
                </span>

                <span className="local-indicator">
                  {window.localTube ? 'Saved on this PC' : 'Saved in LocalTube'}
                </span>
              </div>

              <div className="notes-toolbar">
                <span>YOUR PRIVATE NOTES</span>

                <button
                  className="subtle-btn small"
                  onClick={addTimestamp}
                >
                  + Timestamp
                </button>
              </div>

              <textarea
                className="notes-editor"
                value={notes}
                onChange={event => setNotes(event.target.value)}
                onBlur={() => {
                  if (selected && notesReadyForVideo === selected.id) {
                    persistNotesDraft(selected.id, selected.title, notes).catch(error => {
                      console.error('[LocalTube] Notes blur-save failed:', error);
                      setMessage(`Notes save failed: ${error.message || error}`);
                    });
                  }
                }}
                placeholder="Write notes and timestamps..."
              />

              <div className="notes-footer">
                <span>
                  {notesPath
                    ? (notesPath.startsWith('localtube-note://') ? 'Saved in app database' : notesPath.split(/[\\/]/).pop())
                    : 'Not saved yet'}
                </span>

                <button
                  className="primary-btn compact"
                  onClick={saveNotes}
                >
                  <Check size={16} />
                  Save TXT
                </button>
              </div>

              <div className="tag-editor">
                <label>Tags</label>

                <div>
                  <input
                    value={tags}
                    onChange={event => setTags(event.target.value)}
                    placeholder="java, learning, revision"
                  />

                  <button
                    className="subtle-btn small"
                    onClick={saveTags}
                  >
                    Save tags
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="detail-empty studio-welcome">
              <div className="studio-orbit"><Clapperboard size={31} /></div>
              <span className="eyebrow">YOUR PERSONAL STUDIO</span>
              <h3>Make this moment yours.</h3>
              <p>Choose any title to open its private watch space. Play, save notes, add timestamps and keep everything organized.</p>
              <div className="studio-steps">
                <span><Play size={13} /> WATCH</span>
                <span><NotebookPen size={13} /> CAPTURE NOTES</span>
                <span><Bookmark size={13} /> SAVE FOR LATER</span>
              </div>
              <button className="outline-btn studio-import" onClick={importLocalFiles}><Plus size={15} /> Add your first videos</button>
            </div>
          )}
        </aside>

        <footer className="statusbar">
          <span>
            <span className="green-dot" />
            LOCAL DATABASE CONNECTED
          </span>

          <span>SQLite · Separate local and channel libraries</span>
        </footer>
      </main>

      {showEnhancement && (
        <div className="modal-backdrop" onClick={() => !enhancementBusy && setShowEnhancement(false)}>
          <div className="modal panel enhancement-modal" onClick={event => event.stopPropagation()}>
            <div className="modal-head">
              <div><span className="eyebrow">OPTIONAL DESKTOP PROCESSING</span><h2>Enhance local video</h2></div>
              <button className="icon-btn" disabled={enhancementBusy} onClick={() => setShowEnhancement(false)}><X size={18} /></button>
            </div>
            <p className="hint">Creates a separate processed copy using Lanczos scaling and optional denoise/sharpen filters—not AI super-resolution. Your original is never overwritten. HDR sources are rejected by this SDR-only preset. FFmpeg and FFprobe must be installed and available on PATH.</p>
            {enhancementInfo ? (
              <>
                <div className="enhancement-metadata">
                  <div><span>ORIGINAL</span><strong>{enhancementInfo.width} × {enhancementInfo.height}</strong></div>
                  <div><span>FRAME RATE</span><strong>{Number(enhancementInfo.frameRate || 0).toFixed(2)} fps</strong></div>
                  <div><span>DURATION</span><strong>{Math.floor(enhancementInfo.durationSeconds / 60)}:{String(Math.floor(enhancementInfo.durationSeconds % 60)).padStart(2, '0')}</strong></div>
                  <div><span>CODEC</span><strong>{enhancementInfo.videoCodec}</strong></div>
                  <div><span>ENCODER</span><strong>{enhancementInfo.preferredEncoder || 'libx264'}</strong></div>
                </div>
                <label className="enhancement-field">OUTPUT RESOLUTION
                  <select value={enhancementResolution} disabled={enhancementBusy} onChange={event => setEnhancementResolution(event.target.value)}>
                    {['720p','1080p','1440p','2160p'].map(value => <option key={value} value={value}>{value === '2160p' ? '4K · 2160p' : value}</option>)}
                  </select>
                </label>
                <label className="enhancement-toggle"><input type="checkbox" checked={enhancementDenoise} disabled={enhancementBusy} onChange={event => setEnhancementDenoise(event.target.checked)} /><span><strong>Denoise</strong><small>Apply a moderate FFmpeg hqdn3d filter.</small></span></label>
                <label className="enhancement-toggle"><input type="checkbox" checked={enhancementSharpen} disabled={enhancementBusy} onChange={event => setEnhancementSharpen(event.target.checked)} /><span><strong>Sharpen</strong><small>Apply a restrained unsharp mask.</small></span></label>
                <div className="enhancement-estimate"><span>Estimated output size</span><strong>{formatBytes(enhancementInfo.estimates?.[enhancementResolution] || 0)}</strong><small>Estimate only; actual CRF output varies with content. Check free disk space before processing.</small></div>
                {enhancementBusy && <div className="enhancement-progress"><div><span>Processing{enhancementEta !== null && enhancementProgress < 100 ? ' · ETA ' + formatEta(enhancementEta) : ''}</span><strong>{Math.round(enhancementProgress)}%</strong></div><span><i style={{width: enhancementProgress + '%'}} /></span></div>}
                <div className="enhancement-actions">
                  <button className="primary-btn" disabled={enhancementBusy} onClick={startVideoEnhancement}>{enhancementBusy ? 'Processing…' : 'Create enhanced copy'}</button>
                  {enhancementBusy && <button className="outline-btn" onClick={cancelVideoEnhancement}>Cancel</button>}
                </div>
              </>
            ) : <p className="hint">Inspecting the source video… If this takes a long time, check that FFprobe is installed.</p>}
          </div>
        </div>
      )}

      {showSettings && (
        <div
          className="modal-backdrop"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="modal panel"
            onClick={event => event.stopPropagation()}
          >
            <div className="modal-head">
              <h2>Settings</h2>

              <button
                className="icon-btn"
                onClick={() => setShowSettings(false)}
              >
                <X size={18} />
              </button>
            </div>

            <p className="hint">
              Control recommendations and browsing distractions. Your original
              video files remain in their existing locations.
            </p>

            <div className="settings-group">
              <h3>Focus &amp; distraction controls</h3>
              {[
                ['enabled', 'Enable Focus defaults', 'Prioritise your local library.'],
                ['hideYouTube', 'Hide YouTube discovery', 'Keep channel catalogue access intentional.'],
                ['hideRecommendations', 'Hide recommendations', 'Reduce suggested-content shelves.'],
                ['hideShorts', 'Block Shorts and external navigation', 'Always enforced: the single-video player cannot open YouTube feeds or navigate away.']
              ].map(([key, label, description]) => (
                <label className="setting-row" key={key}>
                  <span><strong>{label}</strong><small>{description}</small></span>
                  <input
                    type="checkbox"
                    checked={key === 'hideShorts' ? true : Boolean(focusSettings[key])}
                    disabled={!settingsReady || key === 'hideShorts'}
                    onChange={event => updateFocusSetting(key, event.target.checked)}
                  />
                </label>
              ))}
            </div>

            <button
              className="outline-btn"
              onClick={async () => {
                const path = await api.getDataPath();
                setMessage(`Database folder: ${path}`);
                setShowSettings(false);
              }}
            >
              Show database folder
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function VideoGrid({ videos, selected, onSelect, onPlay }) {
  if (!videos.length) {
    return (
      <div className="empty-state">
        <p>No videos found in this section.</p>
      </div>
    );
  }

  return (
    <div className="video-grid">
      {videos.map(video => (
        <button
          key={video.id}
          type="button"
          className={`video-card ${
            selected?.id === video.id ? 'selected' : ''
          } ${video.isLocal && video.fileExists === false ? 'unavailable' : ''}`}
          disabled={Boolean(video.isLocal && video.fileExists === false)}
          onClick={() => {
            onSelect(video);
            onPlay(video);
          }}
          title={`Play ${getDisplayVideoTitle(video)}`}
        >
          <div className="thumb">
            {video.thumbnail_url ? (
              <img
                src={video.thumbnail_url}
                alt={getDisplayVideoTitle(video)}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <div className="thumb-placeholder">
                <Play size={27} />
              </div>
            )}

            <span className="card-play-icon" aria-hidden="true">
              <Play size={25} fill="currentColor" />
            </span>
            {Number(video.durationSeconds || video.duration_seconds) > 0 && (
              <span className="video-duration">
                {Math.floor(Number(video.durationSeconds || video.duration_seconds) / 60)}:
                {String(Math.floor(Number(video.durationSeconds || video.duration_seconds) % 60)).padStart(2, '0')}
              </span>
            )}
          </div>

          <div className="video-card-copy">
            <strong>{getDisplayVideoTitle(video)}</strong>
            {!video.isLocal && video.channel_title ? <span>{video.channel_title}</span> : null}
          </div>
          {Number(video.durationSeconds || video.duration_seconds) > 0 && Number(video.progressSeconds || video.position_seconds) > 0 && (
            <div className="card-progress" aria-label="Watch progress">
              <span style={{ width: `${Math.min(100, (Number(video.progressSeconds || video.position_seconds) / Number(video.durationSeconds || video.duration_seconds)) * 100)}%` }} />
            </div>
          )}
        </button>
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
