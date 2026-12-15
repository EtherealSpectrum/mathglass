import { DEFAULTS } from '../../core/constants.js';
import { clamp, isFloatingPanelMode } from '../../core/dom.js';

export const AMBIENT_TRACKS = [
  {
    id: 'ambient-ambient-music',
    title: 'Ambient - Ambient Music',
    artist: 'leberch',
    src: 'assets/music/leberch-ambient-music.mp3',
    creditUrl: 'https://pixabay.com/music/ambient-ambient-ambient-music-595680/',
    isCustom: false,
  },
  {
    id: 'ambient-space-background',
    title: 'Ambient Space Background',
    artist: 'Universfield',
    src: 'assets/music/universfield-ambient-space-background.mp3',
    creditUrl: 'https://pixabay.com/music/ambient-ambient-space-background-350710/',
    isCustom: false,
  },
  {
    id: 'space-ambient',
    title: 'Space Ambient',
    artist: 'leberch',
    src: 'assets/music/leberch-space-ambient.mp3',
    creditUrl: 'https://pixabay.com/music/ambient-space-ambient-509783/',
    isCustom: false,
  },
];

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i;

export const musicState = {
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
  isSeeking: false,
  isVolumeDragging: false,
  currentTime: 0,
  duration: 0,
  errorCount: 0,
  importStatus: '',
  importStatusIsError: false,
};

let customTracks = [];
const customUrlMap = new Map();

export function getCustomTracks() {
  return customTracks;
}

export function setCustomTracks(next) {
  customTracks = Array.isArray(next) ? next : [];
}

export function isInlineEmbedded() {
  if (typeof document === 'undefined' || typeof location === 'undefined') return false;
  return document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
}

export function isExtensionContext() {
  if (typeof location === 'undefined') return false;
  return location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
}

export function isExtensionMusicClient() {
  if (!isExtensionContext()) return false;
  if (typeof window !== 'undefined' && (window.mathglassDesktop?.isDesktop || window.MathGlassAndroid)) {
    return false;
  }
  const rt = (typeof browser !== 'undefined' && browser.runtime) ? browser.runtime
    : (typeof chrome !== 'undefined' && chrome.runtime ? chrome.runtime : null);
  return Boolean(rt && typeof rt.connect === 'function');
}

export function isPeerMusicSyncEnabled() {
  if (isExtensionMusicClient()) return false;
  return isInlineEmbedded() || isFloatingPanelMode();
}

export function isHttpServerMode() {
  return (
    typeof location !== 'undefined' &&
    (location.protocol === 'http:' || location.protocol === 'https:') &&
    typeof fetch === 'function'
  );
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isAcceptedAudioFile(file) {
  if (!file || typeof file !== 'object') return false;
  const type = String(file.type || '').toLowerCase();
  if (type.startsWith('audio/')) return true;
  return AUDIO_EXT_RE.test(String(file.name || ''));
}

export function parseAudioFilename(filename) {
  const base = String(filename || 'Ήχος χρήστη')
    .replace(/\.[^.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = base || 'Ήχος χρήστη';
  const sepMatch = safe.match(/^(.+?)\s[-—]\s(.+)$/);
  if (sepMatch && sepMatch[1].trim() && sepMatch[2].trim()) {
    return {
      artist: sepMatch[1].trim(),
      title: sepMatch[2].trim(),
    };
  }
  return {
    title: safe,
    artist: 'Τοπικό αρχείο',
  };
}

export function getVisibleTracks() {
  if (musicState.customOnly && customTracks.length > 0) {
    return customTracks;
  }
  return [...AMBIENT_TRACKS, ...customTracks];
}

export function getTrackByIndex(idx) {
  const tracks = getVisibleTracks();
  if (!tracks.length) return AMBIENT_TRACKS[0];
  const safeIdx = normalizeTrackIndex(idx, tracks.length);
  return tracks[safeIdx] || tracks[0];
}

export function resolveTrackSrc(track) {
  if (!track) return '';
  if (track.url) return track.url;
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
  if (typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:')) {
    return `/${clean}`;
  }
  return clean;
}

export function revokeTrackUrl(id) {
  const url = customUrlMap.get(id);
  if (url) {
    try { URL.revokeObjectURL(url); } catch { }
    customUrlMap.delete(id);
  }
}

export function revokeAllCustomUrls() {
  for (const id of Array.from(customUrlMap.keys())) {
    revokeTrackUrl(id);
  }
}

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function normalizeTrackIndex(idx, len = getVisibleTracks().length) {
  const n = Math.floor(Number(idx));
  if (!Number.isFinite(n) || n < 0 || n >= len) return 0;
  return n;
}

export function resolveSavedTrackIndex(savedVal) {
  const tracks = getVisibleTracks();
  if (typeof savedVal === 'string' && savedVal.trim()) {
    const byId = tracks.findIndex(t => t.id === savedVal.trim());
    if (byId >= 0) return byId;
  }
  const byNum = Number(savedVal);
  if (Number.isFinite(byNum)) return normalizeTrackIndex(byNum, tracks.length);
  return 0;
}

export function normalizeVolume(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return DEFAULTS.ambientMusicVolume;
  return Math.round(clamp(n, 0, 1) * 100) / 100;
}

export function pickNextIndex(current, shuffle) {
  const tracks = getVisibleTracks();
  if (tracks.length <= 1) return 0;
  if (!shuffle) return (current + 1) % tracks.length;
  const candidates = [];
  for (let i = 0; i < tracks.length; i++) {
    if (i !== current) candidates.push(i);
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function pickPrevIndex(current) {
  const tracks = getVisibleTracks();
  if (tracks.length <= 1) return 0;
  return (current - 1 + tracks.length) % tracks.length;
}

export async function uploadTrackToServer(file, meta) {
  if (!isHttpServerMode()) return null;
  try {
    const res = await fetch('/api/assets/music', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || 'custom-track.mp3'),
        'X-Track-Title': encodeURIComponent(meta.title || 'Ήχος χρήστη'),
        'X-Track-Artist': encodeURIComponent(meta.artist || 'Τοπικό αρχείο'),
      },
      body: file,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item ? { ...data.item, isCustom: true, storedOnServer: true } : null;
  } catch {
    return null;
  }
}

export async function fetchServerCustomTracks() {
  if (!isHttpServerMode()) return null;
  try {
    const res = await fetch('/api/assets/music');
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.items)) return [];
    return data.items.map(item => ({ ...item, isCustom: true, storedOnServer: true }));
  } catch {
    return null;
  }
}
