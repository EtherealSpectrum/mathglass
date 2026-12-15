import { KEYS, DEFAULTS } from '../../core/constants.js';
import { on, clamp } from '../../core/dom.js';
import { set, mirrorSet } from '../../core/storage.js';
import { listCustomTracks, saveCustomTrack, deleteCustomTrack } from '../../core/media-store.js';
import {
  AMBIENT_TRACKS,
  musicState,
  getCustomTracks,
  setCustomTracks,
  isExtensionMusicClient,
  isPeerMusicSyncEnabled,
  isHttpServerMode,
  isAcceptedAudioFile,
  parseAudioFilename,
  getVisibleTracks,
  getTrackByIndex,
  resolveTrackSrc,
  revokeTrackUrl,
  revokeAllCustomUrls,
  normalizeTrackIndex,
  resolveSavedTrackIndex,
  normalizeVolume,
  pickNextIndex,
  pickPrevIndex,
  uploadTrackToServer,
  fetchServerCustomTracks,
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

const MUSIC_PEER_CHANNEL = 'mathglass-ambient-music-sync';
const MUSIC_PEER_MSG_TYPE = 'latex-music-sync';
const PEER_ID = `mg-peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

let peerChannel = null;
let peerMsgSeq = 0;
let peerSyncReady = false;
let remoteOwnerId = null;
let remoteOwnerPlaying = false;
let isLocalOwner = false;
let suppressPeerBroadcast = false;
let peerClaimStamp = 0;
let remoteClaimStamp = 0;
let lastProgressBroadcastAt = 0;
let peerHelloWaiters = [];
let peerWelcomeReceived = false;
let peerHandoffSent = false;
const seenPeerMsgIds = [];
const seenPeerMsgSet = new Set();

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

function nextPeerMsgId() {
  peerMsgSeq += 1;
  return `${PEER_ID}:${peerMsgSeq}`;
}

function markPeerMsgSeen(id) {
  if (!id || typeof id !== 'string') return true;
  if (seenPeerMsgSet.has(id)) return false;
  seenPeerMsgSet.add(id);
  seenPeerMsgIds.push(id);
  if (seenPeerMsgIds.length > 200) {
    const old = seenPeerMsgIds.shift();
    if (old) seenPeerMsgSet.delete(old);
  }
  return true;
}

function postPeerMessage(kind, extra = {}) {
  if (!isPeerMusicSyncEnabled() || onboardingPreview) return false;
  const payload = {
    type: MUSIC_PEER_MSG_TYPE,
    kind,
    senderId: PEER_ID,
    msgId: nextPeerMsgId(),
    ts: Date.now(),
    ...extra,
  };
  let sent = false;
  if (peerChannel) {
    try {
      peerChannel.postMessage(payload);
      sent = true;
    } catch { }
  }
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage(payload, '*');
      sent = true;
    } catch { }
  }
  return sent;
}

function customSignature(list, customOnly) {
  const ids = Array.isArray(list) ? list.map(t => `${t.id}:${t.title}`).join('|') : '';
  return `${customOnly ? '1' : '0'}::${ids}`;
}

function buildPeerSnapshot() {
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(musicState.trackIndex, tracks.length);
  const activeTrack = tracks[safeIdx] || AMBIENT_TRACKS[0];
  const customList = getCustomTracks().map(t => ({
    id: t.id,
    title: t.title,
    artist: t.artist,
    url: t.url || '',
    mimeType: t.mimeType || 'audio/mpeg',
    isCustom: true,
    storedOnServer: Boolean(t.storedOnServer),
    createdAt: t.createdAt || 0,
  }));
  return {
    enabled: Boolean(musicState.enabled),
    trackIndex: safeIdx,
    activeTrackId: activeTrack?.id || musicState.activeTrackId || AMBIENT_TRACKS[0].id,
    volume: musicState.volume,
    muted: Boolean(musicState.muted),
    shuffle: Boolean(musicState.shuffle),
    loopOne: Boolean(musicState.loopOne),
    customOnly: Boolean(musicState.customOnly) && customList.length > 0,
    isPlaying: Boolean(musicState.isPlaying),
    awaitingGesture: Boolean(musicState.awaitingGesture),
    currentTime: readCurrentPositionSec(),
    duration: Number.isFinite(musicState.duration) ? musicState.duration : 0,
    ownerId: isLocalOwner ? PEER_ID : (remoteOwnerPlaying ? remoteOwnerId : null),
    ownerPlaying: Boolean(isLocalOwner && (musicState.isPlaying || pendingPlayPromise)),
    claimStamp: peerClaimStamp,
    customSig: customList.map(t => `${t.id}:${t.title}`).join('|'),
    customTracksMeta: customList,
  };
}

export function broadcastPeerState() {
  if (!isPeerMusicSyncEnabled() || onboardingPreview || suppressPeerBroadcast) return;
  postPeerMessage('state', { state: buildPeerSnapshot() });
}

function broadcastPeerProgress(force = false) {
  if (!isPeerMusicSyncEnabled() || onboardingPreview || !isLocalOwner || suppressPeerBroadcast) return;
  const now = Date.now();
  if (!force && now - lastProgressBroadcastAt < 250) return;
  lastProgressBroadcastAt = now;
  postPeerMessage('progress', {
    currentTime: readCurrentPositionSec(),
    duration: Number.isFinite(musicState.duration) ? musicState.duration : 0,
    activeTrackId: musicState.activeTrackId,
  });
}

export function hasRemoteActiveMusicOwner() {
  return Boolean(
    isPeerMusicSyncEnabled() &&
    !onboardingPreview &&
    remoteOwnerId &&
    remoteOwnerId !== PEER_ID &&
    remoteOwnerPlaying
  );
}

function claimLocalPlaybackOwnership() {
  if (!isPeerMusicSyncEnabled() || onboardingPreview) return;
  const prevRemote = remoteOwnerId;
  isLocalOwner = true;
  remoteOwnerId = null;
  remoteOwnerPlaying = false;
  peerHandoffSent = false;
  peerClaimStamp = Date.now();
  postPeerMessage('yield-audio', {
    targetOwnerId: prevRemote && prevRemote !== PEER_ID ? prevRemote : undefined,
    claimStamp: peerClaimStamp,
  });
}

function yieldLocalAudio(newOwnerId = null, newOwnerPlaying = false, claimStamp = 0) {
  isLocalOwner = false;
  if (newOwnerId && newOwnerId !== PEER_ID) {
    remoteOwnerId = newOwnerId;
    remoteOwnerPlaying = Boolean(newOwnerPlaying);
    if (claimStamp > remoteClaimStamp) remoteClaimStamp = claimStamp;
  }
  clearAbortRetryTimer();
  abortRetryCount = 0;
  pendingPlayPromise = null;
  if (audioEl && !audioEl.paused) {
    try { audioEl.pause(); } catch { }
  }
}

function sendPeerCommand(cmd, extra = {}) {
  if (!isPeerMusicSyncEnabled() || onboardingPreview) return false;
  return postPeerMessage('cmd', { targetId: remoteOwnerId, cmd, ...extra });
}

async function reloadCustomTracksFromPeer() {
  if (!isPeerMusicSyncEnabled()) return;
  try {
    const [savedCustom, serverCustom] = await Promise.all([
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
    const curCustom = getCustomTracks();
    const curMap = new Map(curCustom.map(t => [t.id, t]));
    const reconciled = merged.map(t => {
      const existing = curMap.get(t.id);
      return (existing && !t.blob && existing.blob) ? { ...t, blob: existing.blob } : t;
    });
    setCustomTracks(reconciled);
    lastRenderedCustomSig = customSignature(reconciled, musicState.customOnly);
    callRenderTrackList();
    suppressPeerBroadcast = true;
    try { callSyncUi(); } finally { suppressPeerBroadcast = false; }
  } catch { }
}

function applyRemotePeerState(s, senderId) {
  if (!s || typeof s !== 'object') return;
  const prevTrackId = musicState.activeTrackId;
  const localCustomSig = getCustomTracks().map(t => `${t.id}:${t.title}`).join('|');
  if (typeof s.customSig === 'string' && s.customSig !== localCustomSig) {
    if (Array.isArray(s.customTracksMeta)) {
      const localMap = new Map(getCustomTracks().map(t => [t.id, t]));
      const merged = s.customTracksMeta.map(m => {
        const local = localMap.get(m.id);
        return local ? local : m;
      });
      setCustomTracks(merged);
      callRenderTrackList();
    }
    void reloadCustomTracksFromPeer();
  }

  musicState.enabled = Boolean(s.enabled);
  if (!musicState.isVolumeDragging && s.volume !== undefined) {
    musicState.volume = normalizeVolume(s.volume);
  }
  if (s.muted !== undefined) musicState.muted = Boolean(s.muted);
  if (s.shuffle !== undefined) musicState.shuffle = Boolean(s.shuffle);
  if (s.loopOne !== undefined) musicState.loopOne = Boolean(s.loopOne);
  if (s.customOnly !== undefined) {
    musicState.customOnly = Boolean(s.customOnly) && getCustomTracks().length > 0;
  }
  musicState.isPlaying = Boolean(s.isPlaying);
  musicState.awaitingGesture = Boolean(s.awaitingGesture);

  if (typeof s.activeTrackId === 'string' && s.activeTrackId) {
    musicState.activeTrackId = s.activeTrackId;
    const byId = getVisibleTracks().findIndex(t => t.id === s.activeTrackId);
    musicState.trackIndex = byId >= 0 ? byId : normalizeTrackIndex(s.trackIndex, getVisibleTracks().length);
  } else if (s.trackIndex !== undefined) {
    musicState.trackIndex = normalizeTrackIndex(s.trackIndex, getVisibleTracks().length);
    const t = getVisibleTracks()[musicState.trackIndex];
    if (t) musicState.activeTrackId = t.id;
  }

  if (!musicState.isSeeking) {
    if (Number.isFinite(s.currentTime)) {
      musicState.currentTime = s.currentTime;
      pendingSeekTime = s.currentTime > 0 ? s.currentTime : 0;
    }
    const incomingDur = Number.isFinite(s.duration) ? s.duration : 0;
    const sameTrack = musicState.activeTrackId === prevTrackId;
    musicState.duration = incomingDur > 0 ? incomingDur : (sameTrack ? (musicState.duration || 0) : 0);
  }

  if (s.ownerPlaying && senderId && senderId !== PEER_ID) {
    remoteOwnerId = s.ownerId && s.ownerId !== PEER_ID ? s.ownerId : senderId;
    remoteOwnerPlaying = true;
    isLocalOwner = false;
  } else if (s.ownerPlaying === false && (senderId === remoteOwnerId || s.ownerId === null)) {
    remoteOwnerPlaying = false;
    if (!s.enabled) remoteOwnerId = null;
  }

  if (audioEl && !isLocalOwner) {
    audioEl.volume = musicState.volume;
    audioEl.muted = musicState.muted;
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

  suppressPeerBroadcast = true;
  try {
    callRenderTrackList();
    callSyncUi();
  } finally {
    suppressPeerBroadcast = false;
  }
}

function executePeerCommand(msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.cmd) {
    case 'set-enabled':
      setMusicEnabled(Boolean(msg.enabled), msg.persist !== false);
      break;
    case 'play-pause':
      toggleMusicPlayPause();
      break;
    case 'select':
      selectTrack(msg.index, {
        autoplay: Boolean(msg.autoplay),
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
      if (Number.isFinite(Number(msg.time))) seekTrack(Number(msg.time));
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
      setMusicCustomOnly(Boolean(msg.customOnly), msg.persist !== false);
      break;
    case 'gesture':
      if (musicState.enabled && musicState.awaitingGesture) attemptPlay();
      break;
    default:
      break;
  }
}

function handlePeerSyncMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type !== MUSIC_PEER_MSG_TYPE) return;
  if (!msg.senderId || msg.senderId === PEER_ID) return;
  if (!markPeerMsgSeen(msg.msgId)) return;
  if (!isPeerMusicSyncEnabled() || onboardingPreview) return;

  if (msg.kind === 'hello') {
    if (peerSyncReady) {
      postPeerMessage('welcome', {
        state: buildPeerSnapshot(),
        isPlayingNow: Boolean(isLocalOwner && (musicState.isPlaying || pendingPlayPromise)),
      });
    }
    return;
  }

  if (msg.kind === 'welcome' || msg.kind === 'state') {
    if (msg.kind === 'welcome') {
      peerWelcomeReceived = true;
      const waiters = peerHelloWaiters.splice(0, peerHelloWaiters.length);
      waiters.forEach(resolve => { try { resolve(msg.state || null); } catch { } });
    }
    const s = msg.state;
    if (!s) return;
    const incomingPlaying = Boolean(s.ownerPlaying || msg.isPlayingNow);
    if (isLocalOwner && (musicState.isPlaying || pendingPlayPromise)) {
      if (!incomingPlaying) {
        if (msg.kind === 'state' && !s.enabled) {
          // Non-owner peer explicitly cleared state when neither should conflict unless paused
        }
        return;
      }
      const inStamp = Number(s.claimStamp) || 0;
      const weWin = inStamp < peerClaimStamp || (inStamp === peerClaimStamp && PEER_ID < msg.senderId);
      if (weWin) {
        broadcastPeerState();
        return;
      }
      yieldLocalAudio(s.ownerId || msg.senderId, true, inStamp);
    }
    applyRemotePeerState(s, msg.senderId);
    return;
  }

  if (msg.kind === 'progress') {
    if (isLocalOwner && (musicState.isPlaying || pendingPlayPromise)) return;
    if (!musicState.isSeeking) {
      musicState.currentTime = Number.isFinite(msg.currentTime) ? msg.currentTime : 0;
      const incomingDur = Number.isFinite(msg.duration) ? msg.duration : 0;
      if (incomingDur > 0 || !musicState.duration) musicState.duration = incomingDur;
      if (musicState.currentTime > 0) pendingSeekTime = musicState.currentTime;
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

  if (msg.kind === 'yield-audio') {
    if (!msg.targetOwnerId || msg.targetOwnerId === PEER_ID || isLocalOwner) {
      yieldLocalAudio(msg.senderId, true, Number(msg.claimStamp) || Date.now());
    } else {
      remoteOwnerId = msg.senderId;
      remoteOwnerPlaying = true;
    }
    return;
  }

  if (msg.kind === 'cmd') {
    if (msg.targetId && msg.targetId !== PEER_ID) return;
    if (isLocalOwner || !remoteOwnerId) {
      executePeerCommand(msg);
    }
    return;
  }

  if (msg.kind === 'custom-changed') {
    void reloadCustomTracksFromPeer();
    return;
  }

  if (msg.kind === 'owner-handoff') {
    const alreadyPlayingLocally = Boolean(isLocalOwner && (musicState.isPlaying || pendingPlayPromise));
    if (msg.state) {
      applyRemotePeerState({
        ...msg.state,
        isPlaying: alreadyPlayingLocally,
        ownerPlaying: false,
        ownerId: null,
      }, msg.senderId);
    }
    remoteOwnerId = null;
    remoteOwnerPlaying = false;
    if (msg.shouldTakeOver && !alreadyPlayingLocally) {
      isLocalOwner = true;
      peerClaimStamp = Date.now();
      peerHandoffSent = false;
      musicState.enabled = true;
      setPersistPlayback(true);
      const pos = Number(msg.state?.currentTime);
      pendingSeekTime = Number.isFinite(pos) && pos > 0 ? pos : 0;
      loadTrackIntoAudio(musicState.trackIndex, pendingSeekTime);
      void attemptPlay();
    }
  }
}

export function connectPeerMusicSync(sig) {
  if (!isPeerMusicSyncEnabled()) return;
  if (typeof BroadcastChannel === 'function' && !peerChannel) {
    try {
      peerChannel = new BroadcastChannel(MUSIC_PEER_CHANNEL);
      peerChannel.addEventListener('message', e => handlePeerSyncMessage(e?.data));
    } catch {
      peerChannel = null;
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onWinMsg = e => {
      const d = e?.data;
      if (!d || d.type !== MUSIC_PEER_MSG_TYPE) return;
      if (e.source && e.source !== window && window.parent && e.source !== window.parent) {
        if (e.origin && window.location?.origin && e.origin !== window.location.origin) return;
      }
      handlePeerSyncMessage(d);
    };
    window.addEventListener('message', onWinMsg, false);
    sig?.addEventListener?.('abort', () => {
      try { window.removeEventListener('message', onWinMsg, false); } catch { }
    }, { once: true });
  }
  peerWelcomeReceived = false;
  postPeerMessage('hello');
}

export function markPeerSyncReady() {
  peerSyncReady = true;
  if (isPeerMusicSyncEnabled() && !onboardingPreview && peerWelcomeReceived === false) {
    postPeerMessage('hello');
  }
}

export function waitForPeerWelcome(timeoutMs = 95) {
  if (!isPeerMusicSyncEnabled() || peerWelcomeReceived || hasRemoteActiveMusicOwner()) {
    return Promise.resolve(hasRemoteActiveMusicOwner());
  }
  return new Promise(resolve => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(hasRemoteActiveMusicOwner());
    };
    peerHelloWaiters.push(finish);
    const t = setTimeout(() => {
      const idx = peerHelloWaiters.indexOf(finish);
      if (idx >= 0) peerHelloWaiters.splice(idx, 1);
      finish();
    }, timeoutMs);
  });
}

export function handoffMusicAudio() {
  if (peerHandoffSent) return;
  if (!isPeerMusicSyncEnabled() || onboardingPreview || !isLocalOwner) return;
  if (!musicState.isPlaying && !musicState.enabled && !pendingPlayPromise) return;
  peerHandoffSent = true;
  const wasPlaying = Boolean(musicState.isPlaying || pendingPlayPromise);
  savePlaybackPositionNow(false, { allowPaused: true });
  const snap = buildPeerSnapshot();
  isLocalOwner = false;
  clearAbortRetryTimer();
  pendingPlayPromise = null;
  if (audioEl && !audioEl.paused) {
    try { audioEl.pause(); } catch { }
  }
  postPeerMessage('owner-handoff', {
    state: snap,
    shouldTakeOver: wasPlaying,
  });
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
    if (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner) {
      try { audio.pause(); } catch { }
      return;
    }
    peerHandoffSent = false;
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
    broadcastPeerState();
    callSyncUi();
  }, false, sig);

  on(audio, 'pause', () => {
    if (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner) {
      return;
    }
    musicState.isPlaying = false;
    const pos = readCurrentPositionSec();
    if (!onboardingPreview && persistPlayback && pos > 0) {
      pendingSeekTime = pos;
      musicState.currentTime = pos;
      set(KEYS.ambientMusicTrack, getPersistedTrackKey());
      set(KEYS.ambientMusicPosition, pos);
    }
    syncAndroidMusicNotification(true);
    broadcastPeerState();
    callSyncUi();
  }, false, sig);

  const handleMediaSeekEvent = allowClear => {
    if (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner) return;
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
    broadcastPeerProgress(false);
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
    if (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner) return;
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
      broadcastPeerProgress(false);
      callSyncProgress();
    }
  }, false, sig);

  on(audio, 'ended', () => {
    if (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner) return;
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
    if (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner) return;
    const tracks = getVisibleTracks();
    musicState.isPlaying = false;
    musicState.errorCount += 1;
    if (musicState.enabled && tracks.length > 1 && musicState.errorCount < tracks.length) {
      const nextIdx = (musicState.trackIndex + 1) % tracks.length;
      selectTrack(nextIdx, { autoplay: true, persistChoice: true });
    } else {
      broadcastPeerState();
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
  if (isPeerMusicSyncEnabled() && !onboardingPreview) {
    if (hasRemoteActiveMusicOwner()) {
      claimLocalPlaybackOwnership();
    } else if (!isLocalOwner) {
      isLocalOwner = true;
      peerClaimStamp = Date.now();
    }
    peerHandoffSent = false;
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
        if (!musicState.enabled || (isPeerMusicSyncEnabled() && !onboardingPreview && !isLocalOwner)) {
          try { audio.pause(); } catch { }
          if (!musicState.enabled) musicState.isPlaying = false;
          callSyncUi();
          return false;
        }
        if (pendingSeekTime > 0) {
          applyPendingSeek(audio, { allowClear: true });
        }
        musicState.awaitingGesture = false;
        musicState.isPlaying = true;
        broadcastPeerState();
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
        broadcastPeerState();
        callSyncUi();
        return false;
      });
      return pendingPlayPromise;
    }
    abortRetryCount = 0;
    musicState.isPlaying = !audio.paused;
    broadcastPeerState();
    callSyncUi();
    return Promise.resolve(musicState.isPlaying);
  } catch {
    pendingPlayPromise = null;
    musicState.isPlaying = false;
    if (musicState.enabled) {
      musicState.awaitingGesture = true;
      armFirstGestureUnlock();
    }
    broadcastPeerState();
    callSyncUi();
    return Promise.resolve(false);
  }
}

export function setMusicEnabled(enabled, shouldPersist = true) {
  const next = Boolean(enabled);
  if (isExtensionMusicClient()) {
    musicState.enabled = next;
    if (!next) {
      clearAbortRetryTimer();
      abortRetryCount = 0;
    }
    sendMusicCommand('set-enabled', { enabled: next, persist: shouldPersist });
    callSyncUi();
    return;
  }
  if (!next && hasRemoteActiveMusicOwner()) {
    musicState.enabled = false;
    musicState.awaitingGesture = false;
    musicState.isPlaying = false;
    sendPeerCommand('set-enabled', { enabled: false, persist: shouldPersist });
    callSyncUi();
    return;
  }
  musicState.enabled = next;
  if (!next) {
    clearAbortRetryTimer();
    abortRetryCount = 0;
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
    claimLocalPlaybackOwnership();
    attemptPlay();
  } else {
    isLocalOwner = false;
    musicState.awaitingGesture = false;
    musicState.isPlaying = false;
    if (audioEl) {
      try { audioEl.pause(); } catch { }
    }
    syncAndroidMusicNotification(true);
    broadcastPeerState();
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
      claimLocalPlaybackOwnership();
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
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('select', { index: idx, autoplay, persist: persistChoice, forceReload });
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
    claimLocalPlaybackOwnership();
    attemptPlay();
  } else {
    broadcastPeerState();
    callSyncUi();
  }
}

export function nextTrack() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('next');
    return;
  }
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('next');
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
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('prev');
    return;
  }
  const audio = audioEl;
  const curPos = readCurrentPositionSec();
  if (audio && curPos > 4) {
    pendingSeekTime = 0;
    try { audio.currentTime = 0; } catch { }
    musicState.currentTime = 0;
    if (!onboardingPreview) set(KEYS.ambientMusicPosition, 0);
    broadcastPeerProgress(true);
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
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('seek', { time: clamped });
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
  broadcastPeerProgress(true);
  broadcastPeerState();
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
  if (hasRemoteActiveMusicOwner()) {
    if (musicState.muted === false && v > 0) {
      if (shouldPersist) set(KEYS.ambientMusicMuted, false);
      else mirrorSet(KEYS.ambientMusicMuted, false);
    }
    if (shouldPersist) set(KEYS.ambientMusicVolume, v);
    else mirrorSet(KEYS.ambientMusicVolume, v);
    sendPeerCommand('set-volume', { volume: v, persist: shouldPersist });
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
  broadcastPeerState();
  callSyncUi();
}

export function toggleMusicMuted() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('toggle-mute');
    return;
  }
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('toggle-mute');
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
  broadcastPeerState();
  callSyncUi();
}

export function toggleMusicShuffle() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('toggle-shuffle');
    return;
  }
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('toggle-shuffle');
    return;
  }
  musicState.shuffle = !musicState.shuffle;
  set(KEYS.ambientMusicShuffle, musicState.shuffle);
  broadcastPeerState();
  callSyncUi();
}

export function toggleMusicLoopOne() {
  if (isExtensionMusicClient()) {
    sendMusicCommand('toggle-loop-one');
    return;
  }
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('toggle-loop-one');
    return;
  }
  musicState.loopOne = !musicState.loopOne;
  set(KEYS.ambientMusicLoopOne, musicState.loopOne);
  broadcastPeerState();
  callSyncUi();
}

export function setMusicCustomOnly(customOnly, shouldPersist = true) {
  if (isExtensionMusicClient()) {
    sendMusicCommand('set-custom-only', { customOnly, persist: shouldPersist });
    return;
  }
  if (hasRemoteActiveMusicOwner()) {
    sendPeerCommand('set-custom-only', { customOnly, persist: shouldPersist });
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
    broadcastPeerState();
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
      if (isPeerMusicSyncEnabled() && !onboardingPreview) {
        claimLocalPlaybackOwnership();
      }
      if (hasRemoteActiveMusicOwner()) {
        sendPeerCommand('select', { index: firstAddedIdx, autoplay: true, persist: true, forceReload: true });
      } else {
        selectTrack(firstAddedIdx, { autoplay: true, persistChoice: true, forceReload: true });
      }
    } else {
      callSyncUi();
    }
    postPeerMessage('custom-changed', { trackId: added[0].id });
    broadcastPeerState();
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
    if (hasRemoteActiveMusicOwner()) {
      sendPeerCommand('select', { index: 0, autoplay: Boolean(musicState.enabled && musicState.isPlaying), persist: true, forceReload: true });
    } else {
      selectTrack(0, { autoplay: musicState.enabled && musicState.isPlaying, persistChoice: true, forceReload: true });
    }
  } else {
    const keptIdx = tracks.findIndex(t => t.id === musicState.activeTrackId);
    musicState.trackIndex = keptIdx >= 0 ? keptIdx : 0;
    broadcastPeerState();
    callSyncUi();
  }
  postPeerMessage('custom-changed', { deletedId: id });
  callSetImportStatus('Το κομμάτι αφαιρέθηκε.', false);
  return true;
}

export function cleanupMusicAudio() {
  handoffMusicAudio();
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
  if (peerChannel) {
    try { peerChannel.close(); } catch { }
    peerChannel = null;
  }
  peerSyncReady = false;
  remoteOwnerId = null;
  remoteOwnerPlaying = false;
  isLocalOwner = false;
  suppressPeerBroadcast = false;
  peerHelloWaiters = [];
  peerWelcomeReceived = false;
  peerHandoffSent = false;
  if (audioEl) {
    try { audioEl.pause(); } catch { }
    audioEl.src = '';
    audioEl = null;
  }
  revokeAllCustomUrls();
  loadedTrackId = null;
  pendingSeekTime = 0;
}
