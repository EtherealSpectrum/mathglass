import { KEYS, DEFAULTS } from '../../core/constants.js';
import { on, clamp } from '../../core/dom.js';
import { set, mirrorSet } from '../../core/storage.js';
import { saveCustomTrack, deleteCustomTrack } from '../../core/media-store.js';
import {
  AMBIENT_TRACKS,
  musicState,
  getCustomTracks,
  setCustomTracks,
  isExtensionMusicClient,
  isHttpServerMode,
  isAcceptedAudioFile,
  parseAudioFilename,
  getVisibleTracks,
  getTrackByIndex,
  resolveTrackSrc,
  revokeTrackUrl,
  revokeAllCustomUrls,
  normalizeTrackIndex,
  normalizeVolume,
  pickNextIndex,
  pickPrevIndex,
  uploadTrackToServer,
} from './tracks.js';

export const musicHooks = {
  onSyncUi: null,
  onSyncProgress: null,
  onRenderTrackList: null,
  onSetImportStatus: null,
};

let audioEl = null;
let loadedTrackId = null;
let pendingSeekTime = 0;
let lastPositionSavedAt = 0;
let persistPlayback = false;
let onboardingPreview = false;
let abortController = null;
let gestureHooked = false;

let androidNotifSessionActive = false;
let lastAndroidNotifSyncAt = 0;

let clientPort = null;
let clientReconnectTimer = null;
let lastClientReconnectAt = 0;
let clientClosing = false;
let lastRenderedCustomSig = '';
let pendingPlayPromise = null;
let abortRetryTimer = null;
let abortRetryCount = 0;

const trackDurationCache = new Map();
let lastSavedDurationSig = '';
let seekRetryCount = 0;

function clearAbortRetryTimer() {
  if (abortRetryTimer) {
    clearTimeout(abortRetryTimer);
    abortRetryTimer = null;
  }
}

export function setMusicAbortController(ac) {
  abortController = ac;
  clientClosing = false;
}

export function setPersistPlayback(val) {
  persistPlayback = Boolean(val);
}

export function setOnboardingPreview(val) {
  onboardingPreview = Boolean(val);
}

export function resetPendingSeekTime() {
  pendingSeekTime = 0;
  seekRetryCount = 0;
}

export function seedTrackDurationCache(trackId, dur) {
  const id = typeof trackId === 'string' ? trackId.trim() : '';
  const d = Number(dur);
  if (id && Number.isFinite(d) && d > 0) {
    trackDurationCache.set(id, d);
  }
}

export function clearTrackDurationCache() {
  trackDurationCache.clear();
  lastSavedDurationSig = '';
}

function persistDurationIfChanged(trackId, dur) {
  if (onboardingPreview || isExtensionMusicClient()) return;
  const id = typeof trackId === 'string' ? trackId.trim() : '';
  const d = Number(dur);
  if (!id || !Number.isFinite(d) || d <= 0) return;
  trackDurationCache.set(id, d);
  const rounded = Math.round(d * 100) / 100;
  const sig = `${id}:${rounded}`;
  if (sig === lastSavedDurationSig) return;
  lastSavedDurationSig = sig;
  set(KEYS.ambientMusicDurationTrack, id);
  set(KEYS.ambientMusicDuration, rounded);
}

export function getAudioEl() {
  return audioEl;
}

export function resetLoadedTrackId() {
  loadedTrackId = null;
  pendingSeekTime = 0;
  seekRetryCount = 0;
}

function getPersistedTrackKey() {
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(musicState.trackIndex, tracks.length);
  const track = tracks[safeIdx] || AMBIENT_TRACKS[0];
  return track.isCustom ? track.id : safeIdx;
}

function resolveSeekTarget(audio, rawTarget) {
  const raw = Number(rawTarget);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const dur = (audio && Number.isFinite(audio.duration)) ? audio.duration : 0;
  return dur > 0 ? clamp(raw, 0, Math.max(0, dur - 0.25)) : raw;
}

function isTimeSeekable(audio, target) {
  if (!audio) return false;
  const seekable = audio.seekable;
  if (!seekable || typeof seekable.length !== 'number') return true;
  if (seekable.length === 0) return false;
  for (let i = 0; i < seekable.length; i++) {
    try {
      if (target >= seekable.start(i) - 0.5 && target <= seekable.end(i) + 0.5) {
        return true;
      }
    } catch { }
  }
  return false;
}

function applyPendingSeek(audio, { allowClear = false, forceSet = false } = {}) {
  if (!audio || !(pendingSeekTime > 0)) return false;
  const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
  const target = resolveSeekTarget(audio, pendingSeekTime);
  if (dur > 0) pendingSeekTime = target;
  if (target <= 0) {
    pendingSeekTime = 0;
    seekRetryCount = 0;
    musicState.currentTime = 0;
    try { audio.currentTime = 0; } catch { }
    return true;
  }
  const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  const activelyPlaying = Boolean(musicState.isPlaying && !audio.paused);
  if (allowClear && activelyPlaying && audio.readyState >= 2 && !audio.seeking && Math.abs(cur - target) <= 1.0) {
    pendingSeekTime = 0;
    seekRetryCount = 0;
    musicState.currentTime = cur;
    return true;
  }
  musicState.currentTime = target;
  if ((forceSet || audio.readyState >= 1) && !audio.seeking && Math.abs(cur - target) > 0.6 && isTimeSeekable(audio, target)) {
    try { audio.currentTime = target; } catch { }
  }
  return false;
}

function readCurrentPositionSec() {
  if (pendingSeekTime > 0) return pendingSeekTime;
  const audioPos = (audioEl && Number.isFinite(audioEl.currentTime)) ? audioEl.currentTime : 0;
  const statePos = Number.isFinite(musicState.currentTime) ? musicState.currentTime : 0;
  const best = audioPos > 0 ? audioPos : statePos;
  return Number.isFinite(best) && best > 0 ? best : 0;
}

export function savePlaybackPositionNow(forceZero = false, { allowPaused = false } = {}) {
  if (isExtensionMusicClient()) return;
  if (forceZero) {
    set(KEYS.ambientMusicPosition, 0);
    return;
  }
  if (onboardingPreview) return;
  if (!allowPaused && (!musicState.enabled || !persistPlayback)) return;
  const pos = readCurrentPositionSec();
  if (pos > 0) {
    lastPositionSavedAt = Date.now();
    set(KEYS.ambientMusicTrack, getPersistedTrackKey());
    set(KEYS.ambientMusicPosition, pos);
    persistDurationIfChanged(musicState.activeTrackId, musicState.duration);
  }
}

function hasAndroidMusicBridge() {
  return typeof window !== 'undefined'
    && Boolean(window.MathGlassAndroid)
    && typeof window.MathGlassAndroid.updateMusicNotification === 'function';
}

export function clearAndroidMusicNotification() {
  androidNotifSessionActive = false;
  lastAndroidNotifSyncAt = 0;
  try {
    if (typeof window !== 'undefined' && window.MathGlassAndroid?.clearMusicNotification) {
      window.MathGlassAndroid.clearMusicNotification();
    }
  } catch { }
}

export function syncAndroidMusicNotification(force = false) {
  if (isExtensionMusicClient() || !hasAndroidMusicBridge()) return;
  if (musicState.isPlaying) {
    androidNotifSessionActive = true;
  }
  if (!androidNotifSessionActive && !musicState.enabled && !musicState.isPlaying) return;
  const now = Date.now();
  if (!force && now - lastAndroidNotifSyncAt < 900) return;
  lastAndroidNotifSyncAt = now;
  const track = getTrackByIndex(musicState.trackIndex) || AMBIENT_TRACKS[0];
  const title = String(track?.title || 'MathGlass Ambient');
  const artist = String(track?.artist || 'MathGlass');
  const album = track?.isCustom ? 'MathGlass Custom Playlist' : 'MathGlass Ambient Playlist';
  const cur = readCurrentPositionSec();
  const dur = Number.isFinite(musicState.duration) ? musicState.duration : 0;
  try {
    window.MathGlassAndroid.updateMusicNotification(
      Boolean(musicState.enabled || androidNotifSessionActive),
      Boolean(musicState.isPlaying),
      title,
      artist,
      album,
      cur,
      dur
    );
  } catch { }
}

function callSyncUi() {
  musicHooks.onSyncUi?.();
}

function callSyncProgress() {
  musicHooks.onSyncProgress?.();
}

function callRenderTrackList() {
  musicHooks.onRenderTrackList?.();
}

function callSetImportStatus(msg, isError = false) {
  musicHooks.onSetImportStatus?.(msg, isError);
}

function getExtensionRuntime() {
  if (typeof browser !== 'undefined' && browser.runtime?.connect) return browser.runtime;
  if (typeof chrome !== 'undefined' && chrome.runtime?.connect) return chrome.runtime;
  return null;
}

export function sendMusicCommand(cmd, extra = {}) {
  if (!isExtensionMusicClient()) return false;
  if (!clientPort) connectExtensionMusicClient();
  if (!clientPort) return false;
  try {
    clientPort.postMessage({ type: 'music-cmd', cmd, ...extra });
    return true;
  } catch {
    return false;
  }
}

function customSignature(list, customOnly) {
  const ids = Array.isArray(list) ? list.map(t => `${t.id}:${t.title}`).join('|') : '';
  return `${customOnly ? '1' : '0'}::${ids}`;
}

function handleHostStateMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'music-import-result') {
    if (msg.ok) {
      const label = msg.count === 1
        ? `Προστέθηκε: ${msg.firstTitle || 'Κομμάτι'}`
        : `Προστέθηκαν ${msg.count} κομμάτια`;
      callSetImportStatus(label, false);
    } else if (msg.error) {
      callSetImportStatus(msg.error, true);
    }
    return;
  }

  if (msg.type === 'music-progress') {
    if (!musicState.isSeeking) {
      musicState.currentTime = Number.isFinite(msg.currentTime) ? msg.currentTime : 0;
      const incomingDur = Number.isFinite(msg.duration) ? msg.duration : 0;
      if (incomingDur > 0 || !musicState.duration) {
        musicState.duration = incomingDur;
      }
      const now = Date.now();
      if (now - lastPositionSavedAt >= 500) {
        lastPositionSavedAt = now;
        mirrorSet(KEYS.ambientMusicTrack, getPersistedTrackKey());
        mirrorSet(KEYS.ambientMusicPosition, musicState.currentTime);
        if (musicState.duration > 0 && musicState.activeTrackId) {
          mirrorSet(KEYS.ambientMusicDuration, musicState.duration);
          mirrorSet(KEYS.ambientMusicDurationTrack, musicState.activeTrackId);
        }
      }
      callSyncProgress();
    }
    return;
  }

  if (msg.type !== 'music-state' || !msg.state) return;
  const s = msg.state;
  const prevTrackId = musicState.activeTrackId;
  const incomingCustom = Array.isArray(msg.customTracks) ? msg.customTracks : null;
  const nextSig = customSignature(incomingCustom ?? getCustomTracks(), Boolean(s.customOnly));

  if (incomingCustom) {
    setCustomTracks(incomingCustom);
  }
  musicState.enabled = Boolean(s.enabled);
  musicState.trackIndex = Number.isFinite(Number(s.trackIndex)) ? Number(s.trackIndex) : 0;
  musicState.activeTrackId = typeof s.activeTrackId === 'string' ? s.activeTrackId : AMBIENT_TRACKS[0].id;
  if (!musicState.isVolumeDragging) {
    musicState.volume = normalizeVolume(s.volume);
  }
  musicState.muted = Boolean(s.muted);
  musicState.shuffle = Boolean(s.shuffle);
  musicState.loopOne = Boolean(s.loopOne);
  musicState.customOnly = Boolean(s.customOnly) && getCustomTracks().length > 0;
  musicState.isPlaying = Boolean(s.isPlaying);
  musicState.awaitingGesture = Boolean(s.awaitingGesture);
  if (!musicState.isSeeking) {
    musicState.currentTime = Number.isFinite(s.currentTime) ? s.currentTime : 0;
    const incomingDur = Number.isFinite(s.duration) ? s.duration : 0;
    const sameTrack = musicState.activeTrackId === prevTrackId;
    musicState.duration = incomingDur > 0 ? incomingDur : (sameTrack ? (musicState.duration || 0) : 0);
  }

  mirrorSet(KEYS.ambientMusicEnabled, musicState.enabled);
  mirrorSet(KEYS.ambientMusicTrack, getPersistedTrackKey());
  mirrorSet(KEYS.ambientMusicPosition, Number.isFinite(musicState.currentTime) ? musicState.currentTime : 0);
  if (musicState.duration > 0 && musicState.activeTrackId) {
    mirrorSet(KEYS.ambientMusicDuration, musicState.duration);
    mirrorSet(KEYS.ambientMusicDurationTrack, musicState.activeTrackId);
  }
  mirrorSet(KEYS.ambientMusicVolume, musicState.volume);
  mirrorSet(KEYS.ambientMusicMuted, musicState.muted);
  mirrorSet(KEYS.ambientMusicShuffle, musicState.shuffle);
  mirrorSet(KEYS.ambientMusicLoopOne, musicState.loopOne);
  mirrorSet(KEYS.ambientMusicCustomOnly, musicState.customOnly);

  if (nextSig !== lastRenderedCustomSig) {
    lastRenderedCustomSig = nextSig;
    callRenderTrackList();
  }
  if (musicState.enabled && musicState.awaitingGesture) {
    armFirstGestureUnlock();
  }
  callSyncUi();
}

export function connectExtensionMusicClient() {
  if (!isExtensionMusicClient() || clientClosing) return null;
  if (clientPort) return clientPort;
  const rt = getExtensionRuntime();
  if (!rt) return null;

  try {
    const port = rt.connect({ name: 'mathglass-music-client' });
    clientPort = port;
    port.onMessage.addListener(handleHostStateMessage);
    port.onDisconnect.addListener(() => {
      if (clientPort === port) clientPort = null;
      if (clientClosing || abortController?.signal?.aborted) return;
      const now = Date.now();
      if (now - lastClientReconnectAt < 800) return;
      lastClientReconnectAt = now;
      clearTimeout(clientReconnectTimer);
      clientReconnectTimer = setTimeout(() => {
        connectExtensionMusicClient();
      }, 250);
    });
    port.postMessage({ type: 'music-client-hello' });
    return port;
  } catch {
    clientPort = null;
    return null;
  }
}

export function ensureAudio() {
  if (isExtensionMusicClient()) return null;
  if (audioEl || typeof Audio === 'undefined') return audioEl;
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.loop = false;
  audio.volume = musicState.volume;
  audio.muted = musicState.muted;

  const sig = abortController?.signal;

  on(audio, 'playing', () => {
    musicState.isPlaying = true;
    musicState.awaitingGesture = false;
    musicState.errorCount = 0;
    if (pendingSeekTime > 0) {
      applyPendingSeek(audio, { allowClear: true, forceSet: true });
    }
    if (persistPlayback) {
      set(KEYS.ambientMusicEnabled, true);
      savePlaybackPositionNow(false);
    }
    syncAndroidMusicNotification(true);
    callSyncUi();
  }, false, sig);

  on(audio, 'pause', () => {
    musicState.isPlaying = false;
    const pos = readCurrentPositionSec();
    if (!onboardingPreview && persistPlayback && pos > 0) {
      pendingSeekTime = pos;
      musicState.currentTime = pos;
      set(KEYS.ambientMusicTrack, getPersistedTrackKey());
      set(KEYS.ambientMusicPosition, pos);
    }
    syncAndroidMusicNotification(true);
    callSyncUi();
  }, false, sig);

  const handleMediaSeekEvent = allowClear => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
    if (dur > 0) {
      musicState.duration = dur;
      persistDurationIfChanged(musicState.activeTrackId, dur);
    } else if (!musicState.duration) {
      musicState.duration = trackDurationCache.get(musicState.activeTrackId) || 0;
    }
    if (pendingSeekTime > 0) {
      const activePlaying = Boolean(musicState.isPlaying && !audio.paused);
      applyPendingSeek(audio, { allowClear: Boolean(allowClear && activePlaying), forceSet: true });
    }
    updateMediaSessionPositionState();
    syncAndroidMusicNotification(false);
    callSyncProgress();
  };

  on(audio, 'loadedmetadata', () => handleMediaSeekEvent(false), false, sig);
  on(audio, 'durationchange', () => handleMediaSeekEvent(false), false, sig);
  on(audio, 'progress', () => handleMediaSeekEvent(false), false, sig);
  on(audio, 'loadeddata', () => handleMediaSeekEvent(true), false, sig);
  on(audio, 'canplay', () => handleMediaSeekEvent(true), false, sig);
  on(audio, 'canplaythrough', () => handleMediaSeekEvent(true), false, sig);

  on(audio, 'seeked', () => {
    if (pendingSeekTime > 0) {
      const target = resolveSeekTarget(audio, pendingSeekTime);
      const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const activePlaying = Boolean(musicState.isPlaying && !audio.paused);
      if (Math.abs(cur - target) <= 1.0) {
        if (activePlaying && audio.readyState >= 2) {
          pendingSeekTime = 0;
          seekRetryCount = 0;
          musicState.currentTime = cur;
        } else {
          pendingSeekTime = target;
          musicState.currentTime = target;
        }
      } else if (audio.readyState >= 2 && isTimeSeekable(audio, target) && seekRetryCount < 3) {
        seekRetryCount += 1;
        musicState.currentTime = target;
        try { audio.currentTime = target; } catch { }
      } else {
        musicState.currentTime = target;
      }
      updateMediaSessionPositionState();
      callSyncProgress();
    }
  }, false, sig);

  on(audio, 'timeupdate', () => {
    if (pendingSeekTime > 0) {
      const activePlaying = Boolean(musicState.isPlaying && !audio.paused);
      applyPendingSeek(audio, { allowClear: activePlaying, forceSet: true });
      if (pendingSeekTime > 0) {
        callSyncProgress();
        return;
      }
    }
    if (!musicState.isPlaying || audio.paused) return;
    if (!musicState.isSeeking) {
      const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      musicState.currentTime = cur;
      if (persistPlayback && !onboardingPreview) {
        const now = Date.now();
        if (now - lastPositionSavedAt >= 500) {
          lastPositionSavedAt = now;
          set(KEYS.ambientMusicTrack, getPersistedTrackKey());
          set(KEYS.ambientMusicPosition, cur);
          persistDurationIfChanged(musicState.activeTrackId, musicState.duration);
        }
      }
      syncAndroidMusicNotification(false);
      callSyncProgress();
    }
  }, false, sig);

  on(audio, 'ended', () => {
    pendingSeekTime = 0;
    seekRetryCount = 0;
    musicState.currentTime = 0;
    set(KEYS.ambientMusicPosition, 0);
    if (!musicState.enabled) return;
    if (musicState.loopOne) {
      audio.currentTime = 0;
      attemptPlay();
      return;
    }
    const nextIdx = pickNextIndex(musicState.trackIndex, musicState.shuffle);
    selectTrack(nextIdx, { autoplay: true, persistChoice: true });
  }, false, sig);

  on(audio, 'error', () => {
    const tracks = getVisibleTracks();
    musicState.isPlaying = false;
    musicState.errorCount += 1;
    if (musicState.enabled && tracks.length > 1 && musicState.errorCount < tracks.length) {
      const nextIdx = (musicState.trackIndex + 1) % tracks.length;
      selectTrack(nextIdx, { autoplay: true, persistChoice: true });
    } else {
      callSyncUi();
    }
  }, false, sig);

  audioEl = audio;
  return audioEl;
}

export function loadTrackIntoAudio(idx, resumeSec = 0) {
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(idx, tracks.length);
  musicState.trackIndex = safeIdx;
  const track = tracks[safeIdx] || AMBIENT_TRACKS[0];
  musicState.activeTrackId = track.id;
  const cachedDur = trackDurationCache.get(track.id) || 0;
  if (isExtensionMusicClient()) {
    if (cachedDur > 0 && !musicState.duration) musicState.duration = cachedDur;
    return;
  }
  const audio = ensureAudio();
  const seekTarget = (Number.isFinite(resumeSec) && resumeSec > 0) ? resumeSec : 0;
  if (audio && loadedTrackId !== track.id) {
    loadedTrackId = track.id;
    seekRetryCount = 0;
    pendingSeekTime = seekTarget;
    musicState.currentTime = seekTarget;
    musicState.duration = cachedDur;
    audio.preload = seekTarget > 0 ? 'auto' : 'metadata';
    audio.src = resolveTrackSrc(track);
    audio.load();
  } else if (audio && seekTarget > 0) {
    audio.preload = 'auto';
    seekRetryCount = 0;
    pendingSeekTime = seekTarget;
    musicState.currentTime = seekTarget;
    if (audio.readyState >= 1) {
      applyPendingSeek(audio, { allowClear: Boolean(musicState.isPlaying && !audio.paused) });
    }
  } else if (cachedDur > 0 && !musicState.duration) {
    musicState.duration = cachedDur;
  }
  updateMediaSessionMetadata();
}

export function updateMediaSessionPositionState() {
  if (isExtensionMusicClient()) return;
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  if (typeof navigator.mediaSession.setPositionState !== 'function') return;
  const dur = Number.isFinite(musicState.duration) ? musicState.duration : 0;
  if (!(dur > 0)) return;
  const pos = clamp(readCurrentPositionSec(), 0, dur);
  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: musicState.isPlaying ? 1 : 0,
      position: pos,
    });
  } catch { }
}

export function updateMediaSessionMetadata() {
  if (isExtensionMusicClient()) return;
  syncAndroidMusicNotification(true);
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const track = getTrackByIndex(musicState.trackIndex);
  if (!track) return;
  try {
    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.isCustom ? 'MathGlass Custom Playlist' : 'MathGlass Ambient Playlist',
      });
    }
    navigator.mediaSession.playbackState = musicState.isPlaying ? 'playing' : 'paused';
    updateMediaSessionPositionState();
  } catch { }
}

export function bindMediaSessionHandlers() {
  if (isExtensionMusicClient()) return;
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const bind = (action, handler) => {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch { }
  };
  bind('play', () => setMusicEnabled(true));
  bind('pause', () => setMusicEnabled(false));
  bind('previoustrack', () => prevTrack());
  bind('nexttrack', () => nextTrack());
  bind('seekto', details => {
    if (Number.isFinite(details?.seekTime)) {
      seekTrack(details.seekTime);
    }
  });
  bind('seekbackward', details => {
    const step = (Number.isFinite(details?.seekOffset) && details.seekOffset > 0) ? details.seekOffset : 10;
    seekTrack(Math.max(0, readCurrentPositionSec() - step));
  });
  bind('seekforward', details => {
    const step = (Number.isFinite(details?.seekOffset) && details.seekOffset > 0) ? details.seekOffset : 10;
    const dur = Number.isFinite(musicState.duration) ? musicState.duration : 0;
    const next = readCurrentPositionSec() + step;
    seekTrack(dur > 0 ? Math.min(dur, next) : next);
  });
}

function armFirstGestureUnlock() {
  if (gestureHooked || typeof window === 'undefined' || !abortController) return;
  gestureHooked = true;
  const sig = abortController.signal;
  const onGesture = e => {
    if (e?.type === 'keydown' && e.key === 'Escape') return;
    if (e?.target?.closest?.('#music-play-btn')) return;
    gestureHooked = false;
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
    if (musicState.enabled && musicState.awaitingGesture) {
      if (isExtensionMusicClient()) {
        sendMusicCommand('gesture');
      } else {
        attemptPlay();
      }
    }
  };
  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true, signal: sig });
  window.addEventListener('keydown', onGesture, { capture: true, passive: true, signal: sig });
}

export function attemptPlay() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('gesture');
    return Promise.resolve(true);
  }
  if (pendingPlayPromise) return pendingPlayPromise;
  clearAbortRetryTimer();
  const resumePos = pendingSeekTime > 0
    ? pendingSeekTime
    : ((musicState.currentTime > 0.6 && (!audioEl || Math.abs((Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0) - musicState.currentTime) > 1.0)) ? musicState.currentTime : 0);
  loadTrackIntoAudio(musicState.trackIndex, resumePos);
  const audio = ensureAudio();
  if (!audio) return Promise.resolve(false);
  if (pendingSeekTime > 0) {
    audio.preload = 'auto';
    if (audio.readyState >= 1) {
      applyPendingSeek(audio, { allowClear: false });
    }
  }
  audio.volume = musicState.volume;
  audio.muted = musicState.muted;
  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      pendingPlayPromise = playPromise.then(() => {
        pendingPlayPromise = null;
        abortRetryCount = 0;
        if (!musicState.enabled) {
          try { audio.pause(); } catch { }
          musicState.isPlaying = false;
          callSyncUi();
          return false;
        }
        if (pendingSeekTime > 0) {
          applyPendingSeek(audio, { allowClear: true });
        }
        musicState.awaitingGesture = false;
        musicState.isPlaying = true;
        callSyncUi();
        return true;
      }).catch(err => {
        pendingPlayPromise = null;
        musicState.isPlaying = false;
        if (err && err.name === 'AbortError' && musicState.enabled && abortRetryCount < 4) {
          abortRetryCount += 1;
          clearAbortRetryTimer();
          abortRetryTimer = setTimeout(() => {
            abortRetryTimer = null;
            if (musicState.enabled && !musicState.isPlaying && !abortController?.signal?.aborted) {
              void attemptPlay();
            }
          }, 80);
          callSyncUi();
          return false;
        }
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
          if (musicState.enabled) {
            musicState.awaitingGesture = true;
            armFirstGestureUnlock();
          }
        }
        callSyncUi();
        return false;
      });
      return pendingPlayPromise;
    }
    abortRetryCount = 0;
    musicState.isPlaying = !audio.paused;
    callSyncUi();
    return Promise.resolve(musicState.isPlaying);
  } catch {
    pendingPlayPromise = null;
    musicState.isPlaying = false;
    if (musicState.enabled) {
      musicState.awaitingGesture = true;
      armFirstGestureUnlock();
    }
    callSyncUi();
    return Promise.resolve(false);
  }
}

export function setMusicEnabled(enabled, shouldPersist = true) {
  const next = Boolean(enabled);
  musicState.enabled = next;
  if (!next) {
    clearAbortRetryTimer();
    abortRetryCount = 0;
  }
  if (isExtensionMusicClient()) {
    sendMusicCommand('set-enabled', { enabled: next, persist: shouldPersist });
    callSyncUi();
    return;
  }
  if (shouldPersist) {
    onboardingPreview = false;
    persistPlayback = next;
    set(KEYS.ambientMusicEnabled, next);
    set(KEYS.ambientMusicTrack, getPersistedTrackKey());
    if (!next) {
      const pos = readCurrentPositionSec();
      seekRetryCount = 0;
      pendingSeekTime = pos;
      musicState.currentTime = pos;
      set(KEYS.ambientMusicPosition, pos);
      persistDurationIfChanged(musicState.activeTrackId, musicState.duration);
    } else {
      savePlaybackPositionNow(false, { allowPaused: true });
    }
  } else {
    if (!next) persistPlayback = false;
    mirrorSet(KEYS.ambientMusicEnabled, next);
  }

  if (next) {
    attemptPlay();
  } else {
    musicState.awaitingGesture = false;
    musicState.isPlaying = false;
    if (audioEl) {
      try { audioEl.pause(); } catch { }
    }
    syncAndroidMusicNotification(true);
    callSyncUi();
  }
}

export function toggleMusicPlayPause() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('play-pause');
    return;
  }
  if (musicState.enabled && (musicState.isPlaying || musicState.awaitingGesture)) {
    if (musicState.awaitingGesture) {
      persistPlayback = true;
      set(KEYS.ambientMusicEnabled, true);
      attemptPlay();
    } else {
      setMusicEnabled(false, true);
    }
  } else {
    setMusicEnabled(true, true);
  }
}

export function selectTrack(idx, { autoplay = musicState.enabled, persistChoice = true, forceReload = false } = {}) {
  if (isExtensionMusicClient()) {
    sendMusicCommand('select', { index: idx, autoplay, persist: persistChoice, forceReload });
    return;
  }
  clearAbortRetryTimer();
  abortRetryCount = 0;
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(idx, tracks.length);
  const track = tracks[safeIdx] || AMBIENT_TRACKS[0];
  pendingSeekTime = 0;
  if (forceReload) loadedTrackId = null;
  loadTrackIntoAudio(safeIdx, 0);
  const persistedVal = track.isCustom ? track.id : safeIdx;
  if (persistChoice) {
    set(KEYS.ambientMusicTrack, persistedVal);
    set(KEYS.ambientMusicPosition, 0);
  } else {
    mirrorSet(KEYS.ambientMusicTrack, persistedVal);
  }

  if (autoplay) {
    musicState.enabled = true;
    if (persistChoice) {
      persistPlayback = true;
      set(KEYS.ambientMusicEnabled, true);
    }
    attemptPlay();
  } else {
    callSyncUi();
  }
}

export function nextTrack() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('next');
    return;
  }
  const idx = pickNextIndex(musicState.trackIndex, musicState.shuffle);
  selectTrack(idx, { autoplay: true, persistChoice: true });
}

export function prevTrack() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('prev');
    return;
  }
  const audio = audioEl;
  const curPos = readCurrentPositionSec();
  if (audio && curPos > 4) {
    pendingSeekTime = 0;
    try { audio.currentTime = 0; } catch { }
    musicState.currentTime = 0;
    if (!onboardingPreview) set(KEYS.ambientMusicPosition, 0);
    callSyncProgress();
    return;
  }
  const idx = pickPrevIndex(musicState.trackIndex);
  selectTrack(idx, { autoplay: true, persistChoice: true });
}

export function seekTrack(targetSec) {
  if (!Number.isFinite(targetSec)) return;
  const clamped = clamp(targetSec, 0, musicState.duration || targetSec);
  musicState.currentTime = clamped;
  if (isExtensionMusicClient()) {
    sendMusicCommand('seek', { time: clamped });
    callSyncProgress();
    return;
  }
  seekRetryCount = 0;
  pendingSeekTime = clamped <= 0 ? 0 : clamped;
  if (audioEl) {
    try {
      if (clamped <= 0) {
        audioEl.currentTime = 0;
      } else {
        audioEl.preload = 'auto';
        if (audioEl.readyState >= 1) {
          applyPendingSeek(audioEl, { allowClear: Boolean(musicState.isPlaying && !audioEl.paused), forceSet: true });
        }
      }
    } catch { }
  }
  if (!onboardingPreview) {
    lastPositionSavedAt = Date.now();
    set(KEYS.ambientMusicTrack, getPersistedTrackKey());
    set(KEYS.ambientMusicPosition, clamped);
    persistDurationIfChanged(musicState.activeTrackId, musicState.duration);
  }
  updateMediaSessionPositionState();
  syncAndroidMusicNotification(true);
  callSyncProgress();
}

export function skipMusicBy(deltaSec) {
  const step = Number(deltaSec);
  if (!Number.isFinite(step) || step === 0) return;
  const cur = readCurrentPositionSec();
  const dur = Number.isFinite(musicState.duration) ? musicState.duration : 0;
  const next = dur > 0 ? clamp(cur + step, 0, dur) : Math.max(0, cur + step);
  seekTrack(next);
}

export function setMusicVolume(volume, shouldPersist = true) {
  const v = normalizeVolume(volume);
  musicState.volume = v;
  if (v > 0 && musicState.muted) {
    musicState.muted = false;
  }
  if (isExtensionMusicClient()) {
    sendMusicCommand('set-volume', { volume: v, persist: shouldPersist });
    callSyncUi();
    return;
  }
  if (musicState.muted === false && v > 0) {
    if (shouldPersist) set(KEYS.ambientMusicMuted, false);
    else mirrorSet(KEYS.ambientMusicMuted, false);
  }
  if (audioEl) {
    audioEl.volume = v;
    audioEl.muted = musicState.muted;
  }
  if (shouldPersist) set(KEYS.ambientMusicVolume, v);
  else mirrorSet(KEYS.ambientMusicVolume, v);
  callSyncUi();
}

export function toggleMusicMuted() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('toggle-mute');
    return;
  }
  const next = !musicState.muted;
  musicState.muted = next;
  if (!next && musicState.volume === 0) {
    musicState.volume = DEFAULTS.ambientMusicVolume;
    set(KEYS.ambientMusicVolume, musicState.volume);
  }
  if (audioEl) {
    audioEl.volume = musicState.volume;
    audioEl.muted = next;
  }
  set(KEYS.ambientMusicMuted, next);
  callSyncUi();
}

export function toggleMusicShuffle() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('toggle-shuffle');
    return;
  }
  musicState.shuffle = !musicState.shuffle;
  set(KEYS.ambientMusicShuffle, musicState.shuffle);
  callSyncUi();
}

export function toggleMusicLoopOne() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('toggle-loop-one');
    return;
  }
  musicState.loopOne = !musicState.loopOne;
  set(KEYS.ambientMusicLoopOne, musicState.loopOne);
  callSyncUi();
}

export function setMusicCustomOnly(customOnly, shouldPersist = true) {
  if (isExtensionMusicClient()) {
    sendMusicCommand('set-custom-only', { customOnly, persist: shouldPersist });
    return;
  }
  const customTracks = getCustomTracks();
  const next = Boolean(customOnly) && customTracks.length > 0;
  const currentTrackId = musicState.activeTrackId;
  musicState.customOnly = next;
  if (shouldPersist) set(KEYS.ambientMusicCustomOnly, next);
  else mirrorSet(KEYS.ambientMusicCustomOnly, next);

  const tracks = getVisibleTracks();
  const keptIdx = tracks.findIndex(t => t.id === currentTrackId);
  callRenderTrackList();
  if (keptIdx >= 0) {
    musicState.trackIndex = keptIdx;
    callSyncUi();
  } else {
    selectTrack(0, { autoplay: musicState.enabled && musicState.isPlaying, persistChoice: true });
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('read-error'));
      reader.readAsDataURL(file);
    } catch (e) {
      reject(e);
    }
  });
}

export async function importCustomAudioFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return [];

  const valid = files.filter(isAcceptedAudioFile);
  const rejectedCount = files.length - valid.length;
  if (!valid.length) {
    callSetImportStatus('Μη υποστηριζόμενος τύπος αρχείου ήχου.', true);
    return [];
  }

  if (isExtensionMusicClient()) {
    callSetImportStatus('Αποθήκευση μουσικής...', false);
    const queued = [];
    for (const file of valid) {
      try {
        const meta = parseAudioFilename(file.name);
        const dataBase64 = await fileToBase64(file);
        const sent = sendMusicCommand('import-custom', {
          files: [{
            name: file.name,
            mimeType: file.type || 'audio/mpeg',
            title: meta.title,
            artist: meta.artist,
            dataBase64,
          }],
        });
        if (sent) queued.push(meta);
      } catch { }
    }
    if (!queued.length) {
      callSetImportStatus('Αποτυχία αποστολής αρχείου ήχου.', true);
    } else if (rejectedCount > 0) {
      callSetImportStatus(`Απεστάλησαν ${queued.length} κομμάτια (${rejectedCount} παραλείφθηκαν)`, false);
    }
    return queued;
  }

  const customTracks = getCustomTracks();
  const added = [];
  for (const file of valid) {
    const meta = parseAudioFilename(file.name);
    const uploaded = await uploadTrackToServer(file, meta);
    if (uploaded) {
      customTracks.push(uploaded);
      added.push(uploaded);
      continue;
    }
    const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const record = {
      id,
      title: meta.title,
      artist: meta.artist,
      mimeType: file.type || 'audio/mpeg',
      blob: file,
      createdAt: Date.now() + added.length,
    };
    const saved = await saveCustomTrack(record);
    if (!saved) {
      callSetImportStatus('Αποτυχία αποθήκευσης στον τοπικό χώρο.', true);
      continue;
    }
    const trackObj = { ...record, isCustom: true, storedOnServer: false };
    customTracks.push(trackObj);
    added.push(trackObj);
  }

  if (added.length > 0) {
    callRenderTrackList();
    const tracks = getVisibleTracks();
    const firstAddedIdx = tracks.findIndex(t => t.id === added[0].id);
    if (firstAddedIdx >= 0) {
      selectTrack(firstAddedIdx, { autoplay: true, persistChoice: true, forceReload: true });
    } else {
      callSyncUi();
    }
    const label = added.length === 1
      ? `Προστέθηκε: ${added[0].title}`
      : `Προστέθηκαν ${added.length} κομμάτια`;
    callSetImportStatus(rejectedCount > 0 ? `${label} (${rejectedCount} παραλείφθηκαν)` : label, false);
  }
  return added;
}

export async function removeCustomTrackById(id) {
  if (isExtensionMusicClient()) {
    sendMusicCommand('delete-custom', { id });
    callSetImportStatus('Το κομμάτι αφαιρέθηκε.', false);
    return true;
  }
  const customTracks = getCustomTracks();
  const idxInCustom = customTracks.findIndex(t => t.id === id);
  if (idxInCustom < 0) return false;
  const target = customTracks[idxInCustom];
  const wasActive = musicState.activeTrackId === id;
  if (target?.storedOnServer && isHttpServerMode()) {
    try { await fetch(`/api/assets/music/${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch { }
  }
  await deleteCustomTrack(id);
  revokeTrackUrl(id);
  customTracks.splice(idxInCustom, 1);
  if (customTracks.length === 0 && musicState.customOnly) {
    musicState.customOnly = false;
    set(KEYS.ambientMusicCustomOnly, false);
  }
  callRenderTrackList();
  const tracks = getVisibleTracks();
  if (wasActive) {
    selectTrack(0, { autoplay: musicState.enabled && musicState.isPlaying, persistChoice: true, forceReload: true });
  } else {
    const keptIdx = tracks.findIndex(t => t.id === musicState.activeTrackId);
    musicState.trackIndex = keptIdx >= 0 ? keptIdx : 0;
    callSyncUi();
  }
  callSetImportStatus('Το κομμάτι αφαιρέθηκε.', false);
  return true;
}

export function cleanupMusicAudio() {
  savePlaybackPositionNow(false, { allowPaused: true });
  clearAbortRetryTimer();
  abortRetryCount = 0;
  pendingPlayPromise = null;
  gestureHooked = false;
  clientClosing = true;
  clearTimeout(clientReconnectTimer);
  clientReconnectTimer = null;
  if (clientPort) {
    try { clientPort.disconnect(); } catch { }
    clientPort = null;
  }
  if (audioEl) {
    try { audioEl.pause(); } catch { }
    audioEl.src = '';
    audioEl = null;
  }
  revokeAllCustomUrls();
  loadedTrackId = null;
  pendingSeekTime = 0;
}
