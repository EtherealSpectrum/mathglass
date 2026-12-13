import { KEYS, DEFAULTS } from './core/constants.js';
import { clamp } from './core/dom.js';
import { listCustomTracks, saveCustomTrack, deleteCustomTrack } from './core/media-store.js';
import { AMBIENT_TRACKS, normalizeVolume, normalizeTrackIndex } from './popup/music/tracks.js';

const runtime = (typeof browser !== 'undefined' && browser.runtime) ? browser.runtime
  : (typeof chrome !== 'undefined' && chrome.runtime ? chrome.runtime : null);
const storageLocal = (typeof browser !== 'undefined' && browser.storage?.local) ? browser.storage.local
  : (typeof chrome !== 'undefined' && chrome.storage?.local ? chrome.storage.local : null);

const state = {
  enabled: DEFAULTS.ambientMusicEnabled,
  trackIndex: DEFAULTS.ambientMusicTrack,
  activeTrackId: AMBIENT_TRACKS[0].id,
  volume: DEFAULTS.ambientMusicVolume,
  muted: DEFAULTS.ambientMusicMuted,
  shuffle: DEFAULTS.ambientMusicShuffle,
  loopOne: DEFAULTS.ambientMusicLoopOne,
  customOnly: DEFAULTS.ambientMusicCustomOnly,
  isPlaying: false,
  awaitingGesture: false,
  currentTime: 0,
  duration: 0,
  errorCount: 0,
};

let customTracks = [];
const customUrlMap = new Map();
let audioEl = null;
let loadedTrackId = null;
let pendingSeekTime = 0;
let lastPositionSavedAt = 0;
let persistPlayback = false;
let hostPort = null;
let lastProgressSentAt = 0;
let clientCount = 0;
let initialized = false;
let initPromise = null;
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

function persistDurationIfChanged(trackId, dur) {
  const id = typeof trackId === 'string' ? trackId.trim() : '';
  const d = Number(dur);
  if (!id || !Number.isFinite(d) || d <= 0) return;
  trackDurationCache.set(id, d);
  const rounded = Math.round(d * 100) / 100;
  const sig = `${id}:${rounded}`;
  if (sig === lastSavedDurationSig) return;
  lastSavedDurationSig = sig;
  storageSet({
    [KEYS.ambientMusicDurationTrack]: id,
    [KEYS.ambientMusicDuration]: rounded,
  });
}

function storageGet(keys) {
  if (storageLocal) {
    return new Promise(resolve => {
      let settled = false;
      const finish = r => {
        if (settled) return;
        settled = true;
        resolve(r && typeof r === 'object' ? r : {});
      };
      try {
        const p = storageLocal.get(keys, r => {
          const err = typeof chrome !== 'undefined' && chrome.runtime?.lastError;
          finish(err ? {} : r);
        });
        if (p && typeof p.then === 'function') p.then(finish, () => finish({}));
      } catch {
        finish({});
      }
    });
  }
  if (!runtime?.sendMessage) return Promise.resolve({});
  return new Promise(resolve => {
    let settled = false;
    const finish = res => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const data = res && typeof res === 'object'
        ? (res.data && typeof res.data === 'object' ? res.data : res)
        : {};
      resolve(data);
    };
    const timer = setTimeout(() => finish({}), 2000);
    const payload = { type: 'mathglass-music-storage-get', keys };
    try {
      const isFirefoxNs = typeof browser !== 'undefined' && runtime === browser.runtime;
      const p = isFirefoxNs
        ? runtime.sendMessage(payload)
        : runtime.sendMessage(payload, res => {
          const err = typeof chrome !== 'undefined' && chrome.runtime?.lastError;
          finish(err ? {} : res);
        });
      if (p && typeof p.then === 'function') p.then(finish, () => finish({}));
    } catch {
      finish({});
    }
  });
}

function storageSet(obj, { forceMessage = false } = {}) {
  if (!obj || typeof obj !== 'object') return;
  if (storageLocal) {
    try {
      const p = storageLocal.set(obj);
      if (p && typeof p.catch === 'function') p.catch(() => { });
    } catch { }
    return;
  }
  let sentViaPort = false;
  if (hostPort) {
    try {
      hostPort.postMessage({ type: 'music-storage-set', data: obj });
      sentViaPort = true;
    } catch {
      hostPort = null;
    }
  }
  if ((!sentViaPort || forceMessage) && runtime?.sendMessage) {
    const payload = { type: 'mathglass-music-storage-set', data: obj };
    try {
      const isFirefoxNs = typeof browser !== 'undefined' && runtime === browser.runtime;
      const p = isFirefoxNs
        ? runtime.sendMessage(payload)
        : runtime.sendMessage(payload, () => {
          void (typeof chrome !== 'undefined' && chrome.runtime?.lastError);
        });
      if (p && typeof p.catch === 'function') p.catch(() => { });
    } catch { }
  }
}

function getVisibleTracks() {
  if (state.customOnly && customTracks.length > 0) return customTracks;
  return [...AMBIENT_TRACKS, ...customTracks];
}

function resolveSavedTrackIndex(savedVal) {
  const tracks = getVisibleTracks();
  if (typeof savedVal === 'string' && savedVal.trim()) {
    const byId = tracks.findIndex(t => t.id === savedVal.trim());
    if (byId >= 0) return byId;
  }
  const byNum = Number(savedVal);
  if (Number.isFinite(byNum)) return normalizeTrackIndex(byNum, tracks.length);
  return 0;
}

function resolveTrackSrc(track) {
  if (!track) return '';
  if (track.isCustom) {
    if (customUrlMap.has(track.id)) return customUrlMap.get(track.id);
    if (track.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const url = URL.createObjectURL(track.blob);
      customUrlMap.set(track.id, url);
      return url;
    }
    return '';
  }
  const clean = String(track.src || '').replace(/^\/+/, '');
  return runtime?.getURL ? runtime.getURL(clean) : clean;
}

function revokeTrackUrl(id) {
  const url = customUrlMap.get(id);
  if (url) {
    try { URL.revokeObjectURL(url); } catch { }
    customUrlMap.delete(id);
  }
}

function pickNextIndex(current, shuffle) {
  const tracks = getVisibleTracks();
  if (tracks.length <= 1) return 0;
  if (!shuffle) return (current + 1) % tracks.length;
  const candidates = [];
  for (let i = 0; i < tracks.length; i++) {
    if (i !== current) candidates.push(i);
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function pickPrevIndex(current) {
  const tracks = getVisibleTracks();
  if (tracks.length <= 1) return 0;
  return (current - 1 + tracks.length) % tracks.length;
}

function serializeCustomTracks() {
  return customTracks.map(t => ({
    id: t.id,
    title: t.title,
    artist: t.artist,
    mimeType: t.mimeType || 'audio/mpeg',
    createdAt: t.createdAt || 0,
    isCustom: true,
    storedOnServer: false,
  }));
}

function buildStateSnapshot() {
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
  state.trackIndex = safeIdx;
  const active = tracks[safeIdx] || AMBIENT_TRACKS[0];
  state.activeTrackId = active.id;
  return {
    type: 'music-state',
    state: {
      enabled: Boolean(state.enabled),
      trackIndex: safeIdx,
      activeTrackId: state.activeTrackId,
      volume: state.volume,
      muted: Boolean(state.muted),
      shuffle: Boolean(state.shuffle),
      loopOne: Boolean(state.loopOne),
      customOnly: Boolean(state.customOnly),
      isPlaying: Boolean(state.isPlaying),
      awaitingGesture: Boolean(state.awaitingGesture),
      currentTime: Number.isFinite(state.currentTime) ? state.currentTime : 0,
      duration: Number.isFinite(state.duration) ? state.duration : 0,
    },
    customTracks: serializeCustomTracks(),
  };
}

function sendHostMessage(payload) {
  if (!hostPort) return;
  try {
    hostPort.postMessage(payload);
  } catch { }
}

function broadcastState() {
  updateMediaSessionMetadata();
  sendHostMessage(buildStateSnapshot());
}

function broadcastProgress(force = false) {
  const now = Date.now();
  if (!force && now - lastProgressSentAt < 250) return;
  lastProgressSentAt = now;
  sendHostMessage({
    type: 'music-progress',
    currentTime: Number.isFinite(state.currentTime) ? state.currentTime : 0,
    duration: Number.isFinite(state.duration) ? state.duration : 0,
  });
}

function updateMediaSessionPositionState() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  if (typeof navigator.mediaSession.setPositionState !== 'function') return;
  const dur = Number.isFinite(state.duration) ? state.duration : 0;
  if (!(dur > 0)) return;
  const pos = clamp(readCurrentPositionSec(), 0, dur);
  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: state.isPlaying ? 1 : 0,
      position: pos,
    });
  } catch { }
}

function updateMediaSessionMetadata() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const tracks = getVisibleTracks();
  const track = tracks[normalizeTrackIndex(state.trackIndex, tracks.length)] || AMBIENT_TRACKS[0];
  try {
    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.isCustom ? 'MathGlass Custom Playlist' : 'MathGlass Ambient Playlist',
      });
    }
    navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
    updateMediaSessionPositionState();
  } catch { }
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
    state.currentTime = 0;
    try { audio.currentTime = 0; } catch { }
    return true;
  }
  const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  const activelyPlaying = Boolean(state.isPlaying && !audio.paused);
  if (allowClear && activelyPlaying && audio.readyState >= 2 && !audio.seeking && Math.abs(cur - target) <= 1.0) {
    pendingSeekTime = 0;
    seekRetryCount = 0;
    state.currentTime = cur;
    return true;
  }
  state.currentTime = target;
  if ((forceSet || audio.readyState >= 1) && !audio.seeking && Math.abs(cur - target) > 0.6 && isTimeSeekable(audio, target)) {
    try { audio.currentTime = target; } catch { }
  }
  return false;
}

function readCurrentPositionSec() {
  if (pendingSeekTime > 0) return pendingSeekTime;
  const audioPos = (audioEl && Number.isFinite(audioEl.currentTime)) ? audioEl.currentTime : 0;
  const statePos = Number.isFinite(state.currentTime) ? state.currentTime : 0;
  const best = audioPos > 0 ? audioPos : statePos;
  return Number.isFinite(best) && best > 0 ? best : 0;
}

function ensureAudio() {
  if (audioEl || typeof Audio === 'undefined') return audioEl;
  const audio = new Audio();
  audio.preload = 'metadata';
  audio.loop = false;
  audio.volume = state.volume;
  audio.muted = state.muted;

  audio.addEventListener('playing', () => {
    state.isPlaying = true;
    state.awaitingGesture = false;
    state.errorCount = 0;
    if (pendingSeekTime > 0) {
      applyPendingSeek(audio, { allowClear: true, forceSet: true });
    }
    if (persistPlayback) {
      const pos = readCurrentPositionSec();
      const tracks = getVisibleTracks();
      const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
      const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
      storageSet({
        [KEYS.ambientMusicEnabled]: true,
        [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
        [KEYS.ambientMusicPosition]: Number.isFinite(pos) ? pos : 0,
      });
    }
    broadcastState();
  });

  audio.addEventListener('pause', () => {
    state.isPlaying = false;
    const pos = readCurrentPositionSec();
    if (persistPlayback && pos > 0) {
      pendingSeekTime = pos;
      state.currentTime = pos;
      const tracks = getVisibleTracks();
      const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
      const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
      storageSet({
        [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
        [KEYS.ambientMusicPosition]: pos,
      });
    }
    broadcastState();
  });

  const handleMediaSeekEvent = allowClear => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
    if (dur > 0) {
      state.duration = dur;
      persistDurationIfChanged(state.activeTrackId, dur);
    } else if (!state.duration) {
      state.duration = trackDurationCache.get(state.activeTrackId) || 0;
    }
    if (pendingSeekTime > 0) {
      const activePlaying = Boolean(state.isPlaying && !audio.paused);
      applyPendingSeek(audio, { allowClear: Boolean(allowClear && activePlaying), forceSet: true });
    }
    updateMediaSessionPositionState();
    broadcastProgress(true);
  };

  audio.addEventListener('loadedmetadata', () => handleMediaSeekEvent(false));
  audio.addEventListener('durationchange', () => handleMediaSeekEvent(false));
  audio.addEventListener('progress', () => handleMediaSeekEvent(false));
  audio.addEventListener('loadeddata', () => handleMediaSeekEvent(true));
  audio.addEventListener('canplay', () => handleMediaSeekEvent(true));
  audio.addEventListener('canplaythrough', () => handleMediaSeekEvent(true));

  audio.addEventListener('seeked', () => {
    if (pendingSeekTime > 0) {
      const target = resolveSeekTarget(audio, pendingSeekTime);
      const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const activePlaying = Boolean(state.isPlaying && !audio.paused);
      if (Math.abs(cur - target) <= 1.0) {
        if (activePlaying && audio.readyState >= 2) {
          pendingSeekTime = 0;
          seekRetryCount = 0;
          state.currentTime = cur;
        } else {
          pendingSeekTime = target;
          state.currentTime = target;
        }
      } else if (audio.readyState >= 2 && isTimeSeekable(audio, target) && seekRetryCount < 3) {
        seekRetryCount += 1;
        state.currentTime = target;
        try { audio.currentTime = target; } catch { }
      } else {
        state.currentTime = target;
      }
      updateMediaSessionPositionState();
      broadcastProgress(true);
    }
  });

  audio.addEventListener('timeupdate', () => {
    if (pendingSeekTime > 0) {
      const activePlaying = Boolean(state.isPlaying && !audio.paused);
      applyPendingSeek(audio, { allowClear: activePlaying, forceSet: true });
      if (pendingSeekTime > 0) {
        broadcastProgress(false);
        return;
      }
    }
    if (!state.isPlaying || audio.paused) return;
    const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    state.currentTime = cur;
    if (persistPlayback) {
      const now = Date.now();
      if (now - lastPositionSavedAt >= 500) {
        lastPositionSavedAt = now;
        const tracks = getVisibleTracks();
        const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
        const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
        storageSet({
          [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
          [KEYS.ambientMusicPosition]: cur,
        });
        if (state.duration > 0) {
          persistDurationIfChanged(curTrack.id, state.duration);
        }
      }
    }
    broadcastProgress(false);
  });

  audio.addEventListener('ended', () => {
    pendingSeekTime = 0;
    seekRetryCount = 0;
    state.currentTime = 0;
    storageSet({ [KEYS.ambientMusicPosition]: 0 });
    if (!state.enabled) return;
    if (state.loopOne) {
      audio.currentTime = 0;
      void attemptPlay();
      return;
    }
    const nextIdx = pickNextIndex(state.trackIndex, state.shuffle);
    selectTrack(nextIdx, { autoplay: true, persistChoice: true });
  });

  audio.addEventListener('error', () => {
    const tracks = getVisibleTracks();
    state.isPlaying = false;
    state.errorCount += 1;
    if (state.enabled && tracks.length > 1 && state.errorCount < tracks.length) {
      const nextIdx = (state.trackIndex + 1) % tracks.length;
      selectTrack(nextIdx, { autoplay: true, persistChoice: true });
    } else {
      broadcastState();
    }
  });

  audioEl = audio;
  return audioEl;
}

function loadTrackIntoAudio(idx, resumeSec = 0) {
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(idx, tracks.length);
  state.trackIndex = safeIdx;
  const track = tracks[safeIdx] || AMBIENT_TRACKS[0];
  state.activeTrackId = track.id;
  const cachedDur = trackDurationCache.get(track.id) || 0;
  const audio = ensureAudio();
  const seekTarget = (Number.isFinite(resumeSec) && resumeSec > 0) ? resumeSec : 0;
  if (audio && loadedTrackId !== track.id) {
    loadedTrackId = track.id;
    seekRetryCount = 0;
    pendingSeekTime = seekTarget;
    state.currentTime = seekTarget;
    state.duration = cachedDur;
    audio.preload = seekTarget > 0 ? 'auto' : 'metadata';
    audio.src = resolveTrackSrc(track);
    audio.load();
  } else if (audio && seekTarget > 0) {
    audio.preload = 'auto';
    seekRetryCount = 0;
    pendingSeekTime = seekTarget;
    state.currentTime = seekTarget;
    if (audio.readyState >= 1) {
      applyPendingSeek(audio, { allowClear: Boolean(state.isPlaying && !audio.paused) });
    }
  } else if (cachedDur > 0 && !state.duration) {
    state.duration = cachedDur;
  }
  updateMediaSessionMetadata();
}

function attemptPlay() {
  if (pendingPlayPromise) return pendingPlayPromise;
  clearAbortRetryTimer();
  const resumePos = pendingSeekTime > 0
    ? pendingSeekTime
    : ((state.currentTime > 0.6 && (!audioEl || Math.abs((Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0) - state.currentTime) > 1.0)) ? state.currentTime : 0);
  loadTrackIntoAudio(state.trackIndex, resumePos);
  const audio = ensureAudio();
  if (!audio) return Promise.resolve(false);
  if (pendingSeekTime > 0) {
    audio.preload = 'auto';
    if (audio.readyState >= 1) {
      applyPendingSeek(audio, { allowClear: false });
    }
  }
  audio.volume = state.volume;
  audio.muted = state.muted;
  try {
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      pendingPlayPromise = p.then(() => {
        pendingPlayPromise = null;
        abortRetryCount = 0;
        if (!state.enabled || clientCount <= 0) {
          try { audio.pause(); } catch { }
          state.isPlaying = false;
          broadcastState();
          return false;
        }
        if (pendingSeekTime > 0) {
          applyPendingSeek(audio, { allowClear: true });
        }
        state.awaitingGesture = false;
        state.isPlaying = true;
        broadcastState();
        return true;
      }).catch(err => {
        pendingPlayPromise = null;
        state.isPlaying = false;
        if (err && err.name === 'AbortError' && state.enabled && clientCount > 0 && abortRetryCount < 4) {
          abortRetryCount += 1;
          clearAbortRetryTimer();
          abortRetryTimer = setTimeout(() => {
            abortRetryTimer = null;
            if (state.enabled && !state.isPlaying && clientCount > 0) {
              void attemptPlay();
            }
          }, 80);
          broadcastState();
          return false;
        }
        if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
          if (state.enabled) state.awaitingGesture = true;
        }
        broadcastState();
        return false;
      });
      return pendingPlayPromise;
    }
    abortRetryCount = 0;
    state.isPlaying = !audio.paused;
    broadcastState();
    return Promise.resolve(state.isPlaying);
  } catch {
    pendingPlayPromise = null;
    state.isPlaying = false;
    if (state.enabled) state.awaitingGesture = true;
    broadcastState();
    return Promise.resolve(false);
  }
}

function pauseAudio() {
  clearAbortRetryTimer();
  abortRetryCount = 0;
  state.enabled = false;
  persistPlayback = false;
  state.awaitingGesture = false;
  state.isPlaying = false;
  if (audioEl) {
    try { audioEl.pause(); } catch { }
  }
  broadcastState();
}

function pauseForNoClients() {
  clearAbortRetryTimer();
  abortRetryCount = 0;
  const wasPlaying = Boolean(state.enabled && (state.isPlaying || (audioEl && !audioEl.paused) || state.awaitingGesture || pendingPlayPromise));
  const savedPos = readCurrentPositionSec();
  const shouldResumeOnReopen = wasPlaying && persistPlayback;
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
  const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
  state.enabled = shouldResumeOnReopen;
  state.awaitingGesture = false;
  state.isPlaying = false;
  seekRetryCount = 0;
  if (savedPos > 0) {
    pendingSeekTime = savedPos;
    state.currentTime = savedPos;
  }
  storageSet({
    [KEYS.ambientMusicEnabled]: shouldResumeOnReopen,
    [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
    ...(savedPos > 0 ? { [KEYS.ambientMusicPosition]: savedPos } : {}),
  });
  if (state.duration > 0) {
    persistDurationIfChanged(curTrack.id, state.duration);
  }
  if (audioEl) {
    try { audioEl.pause(); } catch { }
  }
  broadcastState();
}

function setMusicEnabled(enabled, shouldPersist = true) {
  const next = Boolean(enabled);
  state.enabled = next;
  if (!next) {
    clearAbortRetryTimer();
    abortRetryCount = 0;
  }
  if (shouldPersist) {
    persistPlayback = next;
    const pos = readCurrentPositionSec();
    const tracks = getVisibleTracks();
    const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
    const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
    if (!next) {
      seekRetryCount = 0;
      pendingSeekTime = pos;
      state.currentTime = pos;
    }
    storageSet({
      [KEYS.ambientMusicEnabled]: next,
      [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
      [KEYS.ambientMusicPosition]: pos,
    });
    if (state.duration > 0) {
      persistDurationIfChanged(curTrack.id, state.duration);
    }
  } else if (!next) {
    persistPlayback = false;
  }
  if (next && clientCount > 0) {
    void attemptPlay();
  } else if (!next) {
    pauseAudio();
  } else {
    broadcastState();
  }
}

function toggleMusicPlayPause() {
  if (state.enabled && (state.isPlaying || state.awaitingGesture)) {
    if (state.awaitingGesture) {
      persistPlayback = true;
      storageSet({ [KEYS.ambientMusicEnabled]: true });
      void attemptPlay();
    } else {
      setMusicEnabled(false, true);
    }
  } else {
    setMusicEnabled(true, true);
  }
}

function selectTrack(idx, { autoplay = state.enabled, persistChoice = true, forceReload = false } = {}) {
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
    storageSet({
      [KEYS.ambientMusicTrack]: persistedVal,
      [KEYS.ambientMusicPosition]: 0,
    });
  }

  if (autoplay && clientCount > 0) {
    state.enabled = true;
    if (persistChoice) {
      persistPlayback = true;
      storageSet({ [KEYS.ambientMusicEnabled]: true });
    }
    void attemptPlay();
  } else {
    broadcastState();
  }
}

function nextTrack() {
  const idx = pickNextIndex(state.trackIndex, state.shuffle);
  selectTrack(idx, { autoplay: true, persistChoice: true });
}

function prevTrack() {
  const curPos = readCurrentPositionSec();
  if (audioEl && curPos > 4) {
    pendingSeekTime = 0;
    try { audioEl.currentTime = 0; } catch { }
    state.currentTime = 0;
    storageSet({ [KEYS.ambientMusicPosition]: 0 });
    broadcastProgress(true);
    return;
  }
  const idx = pickPrevIndex(state.trackIndex);
  selectTrack(idx, { autoplay: true, persistChoice: true });
}

function setMusicVolume(volume, shouldPersist = true) {
  const v = normalizeVolume(volume);
  state.volume = v;
  const updates = {};
  if (v > 0 && state.muted) {
    state.muted = false;
    if (shouldPersist) updates[KEYS.ambientMusicMuted] = false;
  }
  if (audioEl) {
    audioEl.volume = v;
    audioEl.muted = state.muted;
  }
  if (shouldPersist) {
    updates[KEYS.ambientMusicVolume] = v;
    storageSet(updates);
  }
  broadcastState();
}

function toggleMusicMuted() {
  const next = !state.muted;
  state.muted = next;
  const updates = { [KEYS.ambientMusicMuted]: next };
  if (!next && state.volume === 0) {
    state.volume = DEFAULTS.ambientMusicVolume;
    updates[KEYS.ambientMusicVolume] = state.volume;
  }
  if (audioEl) {
    audioEl.volume = state.volume;
    audioEl.muted = next;
  }
  storageSet(updates);
  broadcastState();
}

function toggleMusicShuffle() {
  state.shuffle = !state.shuffle;
  storageSet({ [KEYS.ambientMusicShuffle]: state.shuffle });
  broadcastState();
}

function toggleMusicLoopOne() {
  state.loopOne = !state.loopOne;
  storageSet({ [KEYS.ambientMusicLoopOne]: state.loopOne });
  broadcastState();
}

function setMusicCustomOnly(customOnly, shouldPersist = true) {
  const next = Boolean(customOnly) && customTracks.length > 0;
  const currentTrackId = state.activeTrackId;
  state.customOnly = next;
  if (shouldPersist) storageSet({ [KEYS.ambientMusicCustomOnly]: next });
  const tracks = getVisibleTracks();
  const keptIdx = tracks.findIndex(t => t.id === currentTrackId);
  if (keptIdx >= 0) {
    state.trackIndex = keptIdx;
    broadcastState();
  } else {
    selectTrack(0, { autoplay: state.enabled && state.isPlaying, persistChoice: true });
  }
}

function decodeBase64ToBlob(dataUrlOrBase64, mimeType) {
  let base64 = String(dataUrlOrBase64 || '');
  const commaIdx = base64.indexOf(',');
  if (base64.startsWith('data:') && commaIdx >= 0) {
    base64 = base64.slice(commaIdx + 1);
  }
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'audio/mpeg' });
}

async function importCustomTrackPayload(msg) {
  const items = Array.isArray(msg.files) ? msg.files : [];
  if (!items.length) return;
  const added = [];
  for (const item of items) {
    if (!item?.dataBase64) continue;
    try {
      const blob = decodeBase64ToBlob(item.dataBase64, item.mimeType);
      const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const record = {
        id,
        title: String(item.title || 'Ήχος χρήστη'),
        artist: String(item.artist || 'Τοπικό αρχείο'),
        mimeType: item.mimeType || 'audio/mpeg',
        blob,
        createdAt: Date.now() + added.length,
      };
      const saved = await saveCustomTrack(record);
      if (saved) {
        const trackObj = { ...record, isCustom: true, storedOnServer: false };
        customTracks.push(trackObj);
        added.push(trackObj);
      }
    } catch { }
  }

  if (added.length > 0) {
    const tracks = getVisibleTracks();
    const firstIdx = tracks.findIndex(t => t.id === added[0].id);
    if (firstIdx >= 0) {
      selectTrack(firstIdx, { autoplay: true, persistChoice: true, forceReload: true });
    } else {
      broadcastState();
    }
    sendHostMessage({
      type: 'music-import-result',
      ok: true,
      count: added.length,
      firstTitle: added[0].title,
      requestId: msg.requestId || null,
    });
  } else {
    sendHostMessage({
      type: 'music-import-result',
      ok: false,
      error: 'Αποτυχία αποθήκευσης στον τοπικό χώρο.',
      requestId: msg.requestId || null,
    });
  }
}

async function removeCustomTrackById(id) {
  const idx = customTracks.findIndex(t => t.id === id);
  if (idx < 0) return;
  const wasActive = state.activeTrackId === id;
  await deleteCustomTrack(id);
  revokeTrackUrl(id);
  customTracks.splice(idx, 1);
  if (customTracks.length === 0 && state.customOnly) {
    state.customOnly = false;
    storageSet({ [KEYS.ambientMusicCustomOnly]: false });
  }
  const tracks = getVisibleTracks();
  if (wasActive) {
    selectTrack(0, { autoplay: state.enabled && state.isPlaying, persistChoice: true, forceReload: true });
  } else {
    const keptIdx = tracks.findIndex(t => t.id === state.activeTrackId);
    state.trackIndex = keptIdx >= 0 ? keptIdx : 0;
    broadcastState();
  }
}

function resetAmbientMusicDefaults() {
  persistPlayback = false;
  pendingSeekTime = 0;
  seekRetryCount = 0;
  trackDurationCache.clear();
  lastSavedDurationSig = '';
  state.enabled = DEFAULTS.ambientMusicEnabled;
  state.currentTime = 0;
  state.duration = 0;
  state.volume = DEFAULTS.ambientMusicVolume;
  state.muted = DEFAULTS.ambientMusicMuted;
  state.shuffle = DEFAULTS.ambientMusicShuffle;
  state.loopOne = DEFAULTS.ambientMusicLoopOne;
  state.customOnly = DEFAULTS.ambientMusicCustomOnly;
  storageSet({
    [KEYS.ambientMusicEnabled]: state.enabled,
    [KEYS.ambientMusicPosition]: 0,
    [KEYS.ambientMusicDuration]: 0,
    [KEYS.ambientMusicDurationTrack]: '',
    [KEYS.ambientMusicVolume]: state.volume,
    [KEYS.ambientMusicMuted]: state.muted,
    [KEYS.ambientMusicShuffle]: state.shuffle,
    [KEYS.ambientMusicLoopOne]: state.loopOne,
    [KEYS.ambientMusicCustomOnly]: state.customOnly,
  });
  if (audioEl) {
    try { audioEl.currentTime = 0; } catch { }
  }
  pauseAudio();
  selectTrack(DEFAULTS.ambientMusicTrack, {
    autoplay: false,
    persistChoice: true,
  });
}

function applyPrefsSnapshot(prefs = {}, shouldPersist = true) {
  state.volume = normalizeVolume(prefs.volume);
  state.muted = Boolean(prefs.muted);
  state.shuffle = Boolean(prefs.shuffle);
  state.loopOne = Boolean(prefs.loopOne);
  state.customOnly = Boolean(prefs.customOnly) && customTracks.length > 0;
  if (prefs.enabled === false) {
    state.enabled = false;
    persistPlayback = false;
  }

  if (audioEl) {
    audioEl.volume = state.volume;
    audioEl.muted = state.muted;
  }

  const tracks = getVisibleTracks();
  const nextIdx = resolveSavedTrackIndex(prefs.track);
  loadedTrackId = null;
  pendingSeekTime = 0;
  seekRetryCount = 0;
  loadTrackIntoAudio(nextIdx, 0);

  const resolvedTrack = tracks[nextIdx] || AMBIENT_TRACKS[0];
  const persistedTrackVal = resolvedTrack?.isCustom ? resolvedTrack.id : nextIdx;
  if (shouldPersist) {
    storageSet({
      [KEYS.ambientMusicVolume]: state.volume,
      [KEYS.ambientMusicMuted]: state.muted,
      [KEYS.ambientMusicShuffle]: state.shuffle,
      [KEYS.ambientMusicLoopOne]: state.loopOne,
      [KEYS.ambientMusicCustomOnly]: state.customOnly,
      [KEYS.ambientMusicTrack]: persistedTrackVal,
      [KEYS.ambientMusicEnabled]: false,
      [KEYS.ambientMusicPosition]: 0,
    });
  }

  if (state.isPlaying && state.enabled && clientCount > 0) {
    void attemptPlay();
  } else {
    pauseAudio();
  }
}

function seekTrackTo(rawTargetSec) {
  if (!Number.isFinite(rawTargetSec)) return;
  try {
    const target = clamp(Number(rawTargetSec), 0, state.duration || Number(rawTargetSec));
    state.currentTime = target;
    seekRetryCount = 0;
    pendingSeekTime = target <= 0 ? 0 : target;
    if (audioEl) {
      if (target <= 0) {
        audioEl.currentTime = 0;
      } else {
        audioEl.preload = 'auto';
        if (audioEl.readyState >= 1) {
          applyPendingSeek(audioEl, { allowClear: Boolean(state.isPlaying && !audioEl.paused), forceSet: true });
        }
      }
    }
    const tracks = getVisibleTracks();
    const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
    const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
    lastPositionSavedAt = Date.now();
    storageSet({
      [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
      [KEYS.ambientMusicPosition]: target,
    });
    if (state.duration > 0) {
      persistDurationIfChanged(curTrack.id, state.duration);
    }
    updateMediaSessionPositionState();
    broadcastProgress(true);
  } catch { }
}

async function handleCommand(msg) {
  await ensureInitialized();
  switch (msg.cmd) {
    case 'client-hello':
      clientCount = Math.max(1, Number(msg.clientCount) || 1);
      if (state.enabled && !state.isPlaying) {
        void attemptPlay();
      } else {
        broadcastState();
        broadcastProgress(true);
      }
      break;
    case 'client-count':
      clientCount = Math.max(0, Number(msg.clientCount) || 0);
      if (clientCount === 0) {
        pauseForNoClients();
      }
      break;
    case 'persist-enabled':
      if (state.enabled) {
        persistPlayback = true;
        const rawPos = (audioEl && Number.isFinite(audioEl.currentTime)) ? audioEl.currentTime : state.currentTime;
        const pos = (pendingSeekTime > 0) ? Math.max(rawPos || 0, pendingSeekTime) : rawPos;
        storageSet({
          [KEYS.ambientMusicEnabled]: true,
          [KEYS.ambientMusicPosition]: Number.isFinite(pos) ? pos : 0,
        });
        if (!state.isPlaying && clientCount > 0) {
          void attemptPlay();
        }
      }
      break;
    case 'play-pause':
      toggleMusicPlayPause();
      break;
    case 'set-enabled':
      setMusicEnabled(msg.enabled, msg.persist !== false);
      break;
    case 'select':
      selectTrack(msg.index, {
        autoplay: msg.autoplay !== undefined ? Boolean(msg.autoplay) : state.enabled,
        persistChoice: msg.persist !== false,
        forceReload: Boolean(msg.forceReload),
      });
      break;
    case 'next':
      nextTrack();
      break;
    case 'prev':
      prevTrack();
      break;
    case 'seek':
      seekTrackTo(Number(msg.time));
      break;
    case 'set-volume':
      setMusicVolume(msg.volume, msg.persist !== false);
      break;
    case 'toggle-mute':
      toggleMusicMuted();
      break;
    case 'toggle-shuffle':
      toggleMusicShuffle();
      break;
    case 'toggle-loop-one':
      toggleMusicLoopOne();
      break;
    case 'set-custom-only':
      setMusicCustomOnly(msg.customOnly, msg.persist !== false);
      break;
    case 'import-custom':
      await importCustomTrackPayload(msg);
      break;
    case 'delete-custom':
      if (msg.id) await removeCustomTrackById(msg.id);
      break;
    case 'reset-defaults':
      resetAmbientMusicDefaults();
      break;
    case 'apply-snapshot':
      applyPrefsSnapshot(msg.prefs || {}, msg.shouldPersist !== false);
      break;
    case 'gesture':
      if (state.enabled && !state.isPlaying && clientCount > 0) {
        void attemptPlay();
      }
      break;
    case 'get-state':
      broadcastState();
      broadcastProgress(true);
      break;
  }
}

function bindMediaSessionHandlers() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const bind = (action, handler) => {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch { }
  };
  bind('play', () => setMusicEnabled(true, true));
  bind('pause', () => setMusicEnabled(false, true));
  bind('previoustrack', () => prevTrack());
  bind('nexttrack', () => nextTrack());
  bind('seekto', details => {
    if (Number.isFinite(details?.seekTime)) {
      seekTrackTo(details.seekTime);
    }
  });
  bind('seekbackward', details => {
    const step = (Number.isFinite(details?.seekOffset) && details.seekOffset > 0) ? details.seekOffset : 10;
    seekTrackTo(Math.max(0, readCurrentPositionSec() - step));
  });
  bind('seekforward', details => {
    const step = (Number.isFinite(details?.seekOffset) && details.seekOffset > 0) ? details.seekOffset : 10;
    const dur = Number.isFinite(state.duration) ? state.duration : 0;
    const next = readCurrentPositionSec() + step;
    seekTrackTo(dur > 0 ? Math.min(dur, next) : next);
  });
}

function connectHostPort() {
  if (!runtime?.connect) return;
  try {
    const port = runtime.connect({ name: 'mathglass-music-host' });
    hostPort = port;
    port.onMessage.addListener(msg => {
      if (msg?.type === 'music-cmd') {
        void handleCommand(msg);
      }
    });
    port.onDisconnect.addListener(() => {
      if (hostPort === port) hostPort = null;
    });
    if (initialized) {
      broadcastState();
      broadcastProgress(true);
    }
  } catch { }
}

async function ensureInitialized() {
  if (initialized) return;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    bindMediaSessionHandlers();
    let savedTrackRaw = DEFAULTS.ambientMusicTrack;
    let savedPosition = 0;
    try {
      const [r, savedCustom] = await Promise.all([
        storageGet([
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
      customTracks = (savedCustom || [])
        .filter(item => item?.id)
        .map(item => ({ ...item, isCustom: true, storedOnServer: false }));

      const shouldResume = r[KEYS.ambientMusicEnabled] === true;
      state.enabled = shouldResume;
      persistPlayback = shouldResume;
      const rawPos = Number(r[KEYS.ambientMusicPosition]);
      savedPosition = (Number.isFinite(rawPos) && rawPos > 0) ? rawPos : 0;
      const savedDur = Number(r[KEYS.ambientMusicDuration]);
      const savedDurTrack = typeof r[KEYS.ambientMusicDurationTrack] === 'string' ? r[KEYS.ambientMusicDurationTrack].trim() : '';
      if (savedDurTrack && Number.isFinite(savedDur) && savedDur > 0) {
        trackDurationCache.set(savedDurTrack, savedDur);
      }
      savedTrackRaw = r[KEYS.ambientMusicTrack] ?? DEFAULTS.ambientMusicTrack;
      const vol = r[KEYS.ambientMusicVolume];
      state.volume = vol === undefined ? DEFAULTS.ambientMusicVolume : normalizeVolume(vol);
      const mut = r[KEYS.ambientMusicMuted];
      state.muted = mut === undefined ? DEFAULTS.ambientMusicMuted : Boolean(mut);
      const shf = r[KEYS.ambientMusicShuffle];
      state.shuffle = shf === undefined ? DEFAULTS.ambientMusicShuffle : Boolean(shf);
      const lp1 = r[KEYS.ambientMusicLoopOne];
      state.loopOne = lp1 === undefined ? DEFAULTS.ambientMusicLoopOne : Boolean(lp1);
      const cOnly = r[KEYS.ambientMusicCustomOnly];
      state.customOnly = Boolean(cOnly) && customTracks.length > 0;
    } catch { }

    state.trackIndex = resolveSavedTrackIndex(savedTrackRaw);
    loadTrackIntoAudio(state.trackIndex, savedPosition);
    initialized = true;
    broadcastState();
    broadcastProgress(true);
  })();
  return initPromise;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const flushPos = () => {
    if (!initialized) return;
    const pos = readCurrentPositionSec();
    if (Number.isFinite(pos) && pos > 0) {
      const tracks = getVisibleTracks();
      const safeIdx = normalizeTrackIndex(state.trackIndex, tracks.length);
      const curTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
      storageSet({
        [KEYS.ambientMusicEnabled]: Boolean(state.enabled && persistPlayback),
        [KEYS.ambientMusicTrack]: curTrack.isCustom ? curTrack.id : safeIdx,
        [KEYS.ambientMusicPosition]: pos,
      }, { forceMessage: true });
      if (state.duration > 0) {
        persistDurationIfChanged(curTrack.id, state.duration);
      }
    }
  };
  window.addEventListener('pagehide', flushPos);
  window.addEventListener('beforeunload', flushPos);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushPos();
    });
  }
}

if (runtime?.onMessage) {
  runtime.onMessage.addListener(msg => {
    if (msg?.target === 'offscreen-music' && msg?.action === 'reconnect-host') {
      if (!hostPort) connectHostPort();
      else {
        broadcastState();
        broadcastProgress(true);
      }
    }
  });
}

connectHostPort();
void ensureInitialized();
