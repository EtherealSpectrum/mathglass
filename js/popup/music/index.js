import { KEYS, DEFAULTS } from '../../core/constants.js';
import { get, set, mirrorGet, mirrorSet, onChanged } from '../../core/storage.js';
import { listCustomTracks } from '../../core/media-store.js';
import {
  AMBIENT_TRACKS,
  musicState,
  getCustomTracks,
  setCustomTracks,
  isExtensionMusicClient,
  isPeerMusicSyncEnabled,
  isAcceptedAudioFile,
  parseAudioFilename,
  getVisibleTracks,
  resolveSavedTrackIndex,
  normalizeVolume,
  fetchServerCustomTracks,
} from './tracks.js';
import {
  setMusicAbortController,
  setPersistPlayback,
  setOnboardingPreview,
  resetPendingSeekTime,
  seedTrackDurationCache,
  clearTrackDurationCache,
  savePlaybackPositionNow,
  getAudioEl,
  resetLoadedTrackId,
  loadTrackIntoAudio,
  bindMediaSessionHandlers,
  clearAndroidMusicNotification,
  connectExtensionMusicClient,
  connectPeerMusicSync,
  markPeerSyncReady,
  waitForPeerWelcome,
  handoffMusicAudio,
  hasRemoteActiveMusicOwner,
  broadcastPeerState,
  sendMusicCommand,
  attemptPlay,
  setMusicEnabled,
  toggleMusicPlayPause,
  selectTrack,
  nextTrack,
  prevTrack,
  seekTrack,
  skipMusicBy,
  setMusicVolume,
  toggleMusicMuted,
  toggleMusicShuffle,
  toggleMusicLoopOne,
  setMusicCustomOnly,
  importCustomAudioFiles,
  removeCustomTrackById,
  cleanupMusicAudio,
} from './player.js';
import {
  syncUi,
  renderTrackList,
  closeMusicPopup,
  isMusicPopupOpen,
  toggleMusicPopup,
  toggleMusicFromPanel,
  bindPopupDomEvents,
  clearImportStatusTimer,
} from './ui.js';

export {
  AMBIENT_TRACKS,
  isAcceptedAudioFile,
  parseAudioFilename,
  setMusicEnabled,
  toggleMusicPlayPause,
  selectTrack,
  nextTrack,
  prevTrack,
  seekTrack,
  skipMusicBy,
  setMusicVolume,
  toggleMusicMuted,
  toggleMusicShuffle,
  toggleMusicLoopOne,
  setMusicCustomOnly,
  importCustomAudioFiles,
  removeCustomTrackById,
  closeMusicPopup,
  isMusicPopupOpen,
  toggleMusicPopup,
  toggleMusicFromPanel,
};

let activeInitPromise = null;
let onboardingMusicRequested = false;
let onboardingCompletedPending = false;

export async function startOnboardingMusic() {
  onboardingMusicRequested = true;
  onboardingCompletedPending = false;
  if (activeInitPromise) {
    try { await activeInitPromise; } catch { }
  }
  if (onboardingCompletedPending) {
    onboardingCompletedPending = false;
    onboardingMusicRequested = false;
    setOnboardingPreview(false);
    setMusicEnabled(true, true);
    return;
  }
  if (!onboardingMusicRequested) return;
  setOnboardingPreview(true);
  setMusicEnabled(true, false);
}

export function stopOnboardingMusic() {
  onboardingMusicRequested = false;
  onboardingCompletedPending = false;
  setOnboardingPreview(false);
  if (musicState.enabled || musicState.isPlaying || musicState.awaitingGesture) {
    setMusicEnabled(false, false);
  }
}

export function completeOnboardingMusic() {
  const wasRequested = onboardingMusicRequested;
  onboardingMusicRequested = false;
  setOnboardingPreview(false);
  if (!musicState.enabled) {
    if (wasRequested && activeInitPromise) {
      onboardingCompletedPending = true;
    }
    return;
  }
  if (isExtensionMusicClient()) {
    sendMusicCommand('persist-enabled');
    return;
  }
  setPersistPlayback(true);
  set(KEYS.ambientMusicEnabled, true);
  savePlaybackPositionNow(false, { allowPaused: true });
  if (!musicState.isPlaying) {
    attemptPlay();
  }
}

export function resetAmbientMusicDefaults() {
  onboardingMusicRequested = false;
  onboardingCompletedPending = false;
  setOnboardingPreview(false);
  setPersistPlayback(false);
  resetPendingSeekTime();
  clearTrackDurationCache();
  clearAndroidMusicNotification();
  musicState.enabled = DEFAULTS.ambientMusicEnabled;
  musicState.awaitingGesture = false;
  musicState.isPlaying = false;
  musicState.currentTime = 0;
  musicState.duration = 0;
  musicState.volume = DEFAULTS.ambientMusicVolume;
  musicState.muted = DEFAULTS.ambientMusicMuted;
  musicState.shuffle = DEFAULTS.ambientMusicShuffle;
  musicState.loopOne = DEFAULTS.ambientMusicLoopOne;
  musicState.customOnly = DEFAULTS.ambientMusicCustomOnly;
  if (isExtensionMusicClient()) {
    sendMusicCommand('reset-defaults');
    return;
  }
  const curAudio = getAudioEl();
  if (curAudio) {
    try { curAudio.currentTime = 0; curAudio.pause(); } catch { }
  }
  set(KEYS.ambientMusicEnabled, musicState.enabled);
  set(KEYS.ambientMusicPosition, 0);
  set(KEYS.ambientMusicDuration, 0);
  set(KEYS.ambientMusicDurationTrack, '');
  set(KEYS.ambientMusicVolume, musicState.volume);
  set(KEYS.ambientMusicMuted, musicState.muted);
  set(KEYS.ambientMusicShuffle, musicState.shuffle);
  set(KEYS.ambientMusicLoopOne, musicState.loopOne);
  set(KEYS.ambientMusicCustomOnly, musicState.customOnly);
  renderTrackList();
  selectTrack(DEFAULTS.ambientMusicTrack, {
    autoplay: false,
    persistChoice: true,
  });
}

function handleAndroidMusicAction(action) {
  const raw = String(action || '').trim();
  const normalized = raw.toLowerCase();
  if (normalized.startsWith('seek:')) {
    const targetSec = Number(raw.slice(5));
    if (Number.isFinite(targetSec)) {
      seekTrack(targetSec);
    }
    return;
  }
  switch (normalized) {
    case 'play':
      setMusicEnabled(true, true);
      break;
    case 'pause':
      setMusicEnabled(false, true);
      break;
    case 'toggle':
      toggleMusicPlayPause();
      break;
    case 'prev':
      prevTrack();
      break;
    case 'next':
      nextTrack();
      break;
    case 'rewind':
      skipMusicBy(-10);
      break;
    case 'forward':
      skipMusicBy(10);
      break;
    case 'stop':
      if (musicState.enabled || musicState.isPlaying) {
        setMusicEnabled(false, true);
      }
      clearAndroidMusicNotification();
      break;
    default:
      break;
  }
}

function exposeMusicWindowBridge() {
  if (typeof window === 'undefined') return;
  window.__toggleAmbientMusic = toggleMusicPlayPause;
  window.__toggleMusicFromPanel = toggleMusicFromPanel;
  window.__startOnboardingMusic = startOnboardingMusic;
  window.__stopOnboardingMusic = stopOnboardingMusic;
  window.__completeOnboardingMusic = completeOnboardingMusic;
  window.__nextAmbientTrack = nextTrack;
  window.__prevAmbientTrack = prevTrack;
  window.__closeMusicPopup = closeMusicPopup;
  window.__isMusicPopupOpen = isMusicPopupOpen;
  window.__onMathGlassAndroidMusicAction = handleAndroidMusicAction;
  window.__handoffAmbientMusic = handoffMusicAudio;
  window.__getMusicStatus = () => ({
    enabled: Boolean(musicState.enabled),
    playing: Boolean(musicState.isPlaying),
    waiting: Boolean(musicState.enabled && !musicState.isPlaying && musicState.awaitingGesture),
  });
  window.__resetAmbientMusicDefaults = resetAmbientMusicDefaults;
  window.__getMusicPrefsSnapshot = () => {
    const tracks = getVisibleTracks();
    const activeTrack = tracks[musicState.trackIndex];
    const savedTrack = activeTrack?.isCustom ? activeTrack.id : musicState.trackIndex;
    return {
      enabled: Boolean(musicState.enabled),
      track: savedTrack,
      volume: musicState.volume,
      muted: Boolean(musicState.muted),
      shuffle: Boolean(musicState.shuffle),
      loopOne: Boolean(musicState.loopOne),
      customOnly: Boolean(musicState.customOnly),
    };
  };
  window.__applyMusicPrefsSnapshot = (prefs = {}, shouldPersist = true) => {
    if (isExtensionMusicClient()) {
      const tracks = getVisibleTracks();
      const rawTrack = prefs.track;
      const missingCustomTrack = typeof rawTrack === 'string' && rawTrack.trim() !== '' && !tracks.some(t => t.id === rawTrack.trim());
      sendMusicCommand('apply-snapshot', { prefs, shouldPersist });
      return { missingCustomTrack };
    }
    const write = shouldPersist ? set : mirrorSet;
    musicState.volume = normalizeVolume(prefs.volume);
    musicState.muted = Boolean(prefs.muted);
    musicState.shuffle = Boolean(prefs.shuffle);
    musicState.loopOne = Boolean(prefs.loopOne);
    musicState.customOnly = Boolean(prefs.customOnly) && getCustomTracks().length > 0;
    if (prefs.enabled === false) {
      musicState.enabled = false;
    }

    const audio = getAudioEl();
    if (audio) {
      audio.volume = musicState.volume;
      audio.muted = musicState.muted;
    }

    const tracks = getVisibleTracks();
    const rawTrack = prefs.track;
    const missingCustomTrack = typeof rawTrack === 'string' && rawTrack.trim() !== '' && !tracks.some(t => t.id === rawTrack.trim());
    const nextIdx = resolveSavedTrackIndex(rawTrack);
    renderTrackList();
    resetLoadedTrackId();
    loadTrackIntoAudio(nextIdx);

    const resolvedTrack = tracks[nextIdx] || AMBIENT_TRACKS[0];
    const persistedTrackVal = resolvedTrack?.isCustom ? resolvedTrack.id : nextIdx;
    write(KEYS.ambientMusicVolume, musicState.volume);
    write(KEYS.ambientMusicMuted, musicState.muted);
    write(KEYS.ambientMusicShuffle, musicState.shuffle);
    write(KEYS.ambientMusicLoopOne, musicState.loopOne);
    write(KEYS.ambientMusicCustomOnly, musicState.customOnly);
    write(KEYS.ambientMusicTrack, persistedTrackVal);
    write(KEYS.ambientMusicEnabled, false);
    write(KEYS.ambientMusicPosition, 0);

    if (musicState.isPlaying && musicState.enabled) {
      attemptPlay();
    } else {
      setPersistPlayback(false);
      musicState.enabled = false;
      musicState.awaitingGesture = false;
      musicState.isPlaying = false;
      const curAudio = getAudioEl();
      if (curAudio) {
        try { curAudio.pause(); } catch { }
      }
      syncUi();
    }
    broadcastPeerState();
    return { missingCustomTrack };
  };
}

export function init(ac) {
  const run = (async () => {
    onboardingMusicRequested = false;
    setMusicAbortController(ac);
    const sig = ac.signal;

    bindPopupDomEvents(sig);
    bindMediaSessionHandlers();
    exposeMusicWindowBridge();

    if (isExtensionMusicClient()) {
      try {
        const [r, savedCustom] = await Promise.all([
          get([
            KEYS.ambientMusicEnabled,
            KEYS.ambientMusicPosition,
            KEYS.ambientMusicDuration,
            KEYS.ambientMusicDurationTrack,
            KEYS.ambientMusicTrack,
            KEYS.ambientMusicVolume,
            KEYS.ambientMusicMuted,
            KEYS.ambientMusicShuffle,
            KEYS.ambientMusicLoopOne,
            KEYS.ambientMusicCustomOnly,
          ]),
          listCustomTracks().catch(() => []),
        ]);
        const customList = (savedCustom || [])
          .filter(item => item?.id)
          .map(item => ({ ...item, isCustom: true, storedOnServer: false }));
        setCustomTracks(customList);
        const enRaw = r[KEYS.ambientMusicEnabled] ?? mirrorGet(KEYS.ambientMusicEnabled, 'bool');
        musicState.enabled = enRaw === true;
        musicState.isPlaying = false;
        musicState.awaitingGesture = false;
        const posRaw = r[KEYS.ambientMusicPosition] ?? mirrorGet(KEYS.ambientMusicPosition, 'num');
        const savedPos = (Number.isFinite(Number(posRaw)) && Number(posRaw) > 0) ? Number(posRaw) : 0;
        const durRaw = r[KEYS.ambientMusicDuration] ?? mirrorGet(KEYS.ambientMusicDuration, 'num');
        const savedDur = (Number.isFinite(Number(durRaw)) && Number(durRaw) > 0) ? Number(durRaw) : 0;
        const savedDurTrack = String(r[KEYS.ambientMusicDurationTrack] ?? mirrorGet(KEYS.ambientMusicDurationTrack) ?? '').trim();
        if (savedDurTrack && savedDur > 0) {
          seedTrackDurationCache(savedDurTrack, savedDur);
        }
        const savedTrackRaw = r[KEYS.ambientMusicTrack] ?? mirrorGet(KEYS.ambientMusicTrack) ?? DEFAULTS.ambientMusicTrack;
        const vol = r[KEYS.ambientMusicVolume] ?? mirrorGet(KEYS.ambientMusicVolume, 'num');
        musicState.volume = vol === undefined ? DEFAULTS.ambientMusicVolume : normalizeVolume(vol);
        const mut = r[KEYS.ambientMusicMuted] ?? mirrorGet(KEYS.ambientMusicMuted, 'bool');
        musicState.muted = mut === undefined ? DEFAULTS.ambientMusicMuted : Boolean(mut);
        const shf = r[KEYS.ambientMusicShuffle] ?? mirrorGet(KEYS.ambientMusicShuffle, 'bool');
        musicState.shuffle = shf === undefined ? DEFAULTS.ambientMusicShuffle : Boolean(shf);
        const lp1 = r[KEYS.ambientMusicLoopOne] ?? mirrorGet(KEYS.ambientMusicLoopOne, 'bool');
        musicState.loopOne = lp1 === undefined ? DEFAULTS.ambientMusicLoopOne : Boolean(lp1);
        const cOnly = r[KEYS.ambientMusicCustomOnly] ?? mirrorGet(KEYS.ambientMusicCustomOnly, 'bool');
        musicState.customOnly = Boolean(cOnly) && customList.length > 0;
        musicState.trackIndex = resolveSavedTrackIndex(savedTrackRaw);
        const extTracks = getVisibleTracks();
        const extTrack = extTracks[musicState.trackIndex] || AMBIENT_TRACKS[0];
        musicState.activeTrackId = extTrack.id;
        musicState.currentTime = savedPos;
        musicState.duration = (savedDurTrack === extTrack.id && savedDur > 0) ? savedDur : 0;
      } catch { }

      renderTrackList();
      syncUi();
      connectExtensionMusicClient();

      sig.addEventListener('abort', () => {
        onboardingMusicRequested = false;
        clearImportStatusTimer();
        cleanupMusicAudio();
      }, { once: true });
      return;
    }

    connectPeerMusicSync(sig);

    let savedTrackRaw = DEFAULTS.ambientMusicTrack;
    let savedPosition = 0;
    let shouldResume = false;
    try {
      const [r, savedCustom, serverCustom] = await Promise.all([
        get([
          KEYS.ambientMusicEnabled,
          KEYS.ambientMusicPosition,
          KEYS.ambientMusicDuration,
          KEYS.ambientMusicDurationTrack,
          KEYS.ambientMusicTrack,
          KEYS.ambientMusicVolume,
          KEYS.ambientMusicMuted,
          KEYS.ambientMusicShuffle,
          KEYS.ambientMusicLoopOne,
          KEYS.ambientMusicCustomOnly,
        ]),
        listCustomTracks().catch(() => []),
        fetchServerCustomTracks().catch(() => null),
      ]);

      const merged = [];
      const seenIds = new Set();
      if (Array.isArray(serverCustom)) {
        for (const item of serverCustom) {
          if (item?.id && !seenIds.has(item.id)) {
            seenIds.add(item.id);
            merged.push(item);
          }
        }
      }
      for (const item of (savedCustom || [])) {
        if (item?.id && !seenIds.has(item.id)) {
          seenIds.add(item.id);
          merged.push({ ...item, isCustom: true, storedOnServer: false });
        }
      }
      setCustomTracks(merged);

      if (!hasRemoteActiveMusicOwner()) {
        const enRaw = r[KEYS.ambientMusicEnabled] ?? mirrorGet(KEYS.ambientMusicEnabled, 'bool');
        shouldResume = enRaw === true;
        musicState.enabled = shouldResume;
        setPersistPlayback(shouldResume);
        musicState.isPlaying = false;
        musicState.awaitingGesture = false;

        const posRaw = r[KEYS.ambientMusicPosition] ?? mirrorGet(KEYS.ambientMusicPosition, 'num');
        savedPosition = (Number.isFinite(Number(posRaw)) && Number(posRaw) > 0) ? Number(posRaw) : 0;

        const durRaw = r[KEYS.ambientMusicDuration] ?? mirrorGet(KEYS.ambientMusicDuration, 'num');
        const savedDur = (Number.isFinite(Number(durRaw)) && Number(durRaw) > 0) ? Number(durRaw) : 0;
        const savedDurTrack = String(r[KEYS.ambientMusicDurationTrack] ?? mirrorGet(KEYS.ambientMusicDurationTrack) ?? '').trim();
        if (savedDurTrack && savedDur > 0) {
          seedTrackDurationCache(savedDurTrack, savedDur);
        }

        savedTrackRaw = r[KEYS.ambientMusicTrack] ?? mirrorGet(KEYS.ambientMusicTrack) ?? DEFAULTS.ambientMusicTrack;

        const vol = r[KEYS.ambientMusicVolume] ?? mirrorGet(KEYS.ambientMusicVolume, 'num');
        musicState.volume = vol === undefined ? DEFAULTS.ambientMusicVolume : normalizeVolume(vol);

        const mut = r[KEYS.ambientMusicMuted] ?? mirrorGet(KEYS.ambientMusicMuted, 'bool');
        musicState.muted = mut === undefined ? DEFAULTS.ambientMusicMuted : Boolean(mut);

        const shf = r[KEYS.ambientMusicShuffle] ?? mirrorGet(KEYS.ambientMusicShuffle, 'bool');
        musicState.shuffle = shf === undefined ? DEFAULTS.ambientMusicShuffle : Boolean(shf);

        const lp1 = r[KEYS.ambientMusicLoopOne] ?? mirrorGet(KEYS.ambientMusicLoopOne, 'bool');
        musicState.loopOne = lp1 === undefined ? DEFAULTS.ambientMusicLoopOne : Boolean(lp1);

        const cOnly = r[KEYS.ambientMusicCustomOnly] ?? mirrorGet(KEYS.ambientMusicCustomOnly, 'bool');
        musicState.customOnly = Boolean(cOnly) && merged.length > 0;
      } else {
        shouldResume = false;
      }
    } catch { }

    renderTrackList();
    if (!hasRemoteActiveMusicOwner()) {
      musicState.trackIndex = resolveSavedTrackIndex(savedTrackRaw);
      loadTrackIntoAudio(musicState.trackIndex, savedPosition);
    }
    syncUi();
    markPeerSyncReady();

    if (shouldResume && !hasRemoteActiveMusicOwner()) {
      if (isPeerMusicSyncEnabled()) {
        const remoteActive = await waitForPeerWelcome(100);
        if (!sig.aborted && !remoteActive && !hasRemoteActiveMusicOwner() && musicState.enabled) {
          attemptPlay();
        }
      } else {
        attemptPlay();
      }
    }

    if (typeof window !== 'undefined') {
      const flushPos = () => savePlaybackPositionNow(false, { allowPaused: true });
      const unloadHandoff = () => {
        handoffMusicAudio();
        flushPos();
      };
      window.addEventListener('pagehide', unloadHandoff, { signal: sig });
      window.addEventListener('beforeunload', unloadHandoff, { signal: sig });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) flushPos();
        }, { signal: sig });
      }
    }

    const unsub = onChanged(c => {
      const audio = getAudioEl();
      if (c[KEYS.ambientMusicVolume]) {
        musicState.volume = normalizeVolume(c[KEYS.ambientMusicVolume].newValue);
        if (audio) audio.volume = musicState.volume;
      }
      if (c[KEYS.ambientMusicMuted]) {
        musicState.muted = Boolean(c[KEYS.ambientMusicMuted].newValue);
        if (audio) audio.muted = musicState.muted;
      }
      if (c[KEYS.ambientMusicShuffle]) {
        musicState.shuffle = Boolean(c[KEYS.ambientMusicShuffle].newValue);
      }
      if (c[KEYS.ambientMusicLoopOne]) {
        musicState.loopOne = Boolean(c[KEYS.ambientMusicLoopOne].newValue);
      }
      if (c[KEYS.ambientMusicCustomOnly]) {
        setMusicCustomOnly(Boolean(c[KEYS.ambientMusicCustomOnly].newValue), false);
      }
      if (c[KEYS.ambientMusicTrack]) {
        const nextIdx = resolveSavedTrackIndex(c[KEYS.ambientMusicTrack].newValue);
        if (nextIdx !== musicState.trackIndex) {
          selectTrack(nextIdx, { autoplay: musicState.enabled && musicState.isPlaying, persistChoice: false });
        }
      }
      if (c[KEYS.ambientMusicEnabled] && !c[KEYS.ambientMusicEnabled].newValue && musicState.enabled) {
        setMusicEnabled(false, false);
      }
      syncUi();
    });
    sig.addEventListener('abort', unsub, { once: true });

    sig.addEventListener('abort', () => {
      onboardingMusicRequested = false;
      onboardingCompletedPending = false;
      clearImportStatusTimer();
      clearAndroidMusicNotification();
      cleanupMusicAudio();
    }, { once: true });
  })();
  activeInitPromise = run;
  return run;
}
