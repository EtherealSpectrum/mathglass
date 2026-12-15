import { $, on, clamp } from '../../core/dom.js';
import { positionPopup, repositionOpenPopup, notifyPopupState, requestHostAnchors } from '../toolbar/position.js';
import { getPanelAnchors, setPendingPopupAnchorSync } from '../toolbar/popups.js';
import {
  AMBIENT_TRACKS,
  musicState,
  getCustomTracks,
  escapeHtml,
  getVisibleTracks,
  formatTime,
  normalizeTrackIndex,
} from './tracks.js';
import {
  musicHooks,
  toggleMusicPlayPause,
  selectTrack,
  nextTrack,
  prevTrack,
  seekTrack,
  setMusicVolume,
  toggleMusicMuted,
  toggleMusicShuffle,
  toggleMusicLoopOne,
  setMusicCustomOnly,
  importCustomAudioFiles,
  removeCustomTrackById,
  updateMediaSessionMetadata,
} from './player.js';

let importStatusTimer = null;

export function clearImportStatusTimer() {
  if (importStatusTimer) {
    clearTimeout(importStatusTimer);
    importStatusTimer = null;
  }
}

export function setImportStatus(msg, isError = false) {
  musicState.importStatus = msg || '';
  musicState.importStatusIsError = Boolean(isError);
  clearImportStatusTimer();
  const el = $('#music-import-status');
  if (el) {
    el.textContent = musicState.importStatus;
    el.hidden = !musicState.importStatus;
    el.classList.toggle('is-error', musicState.importStatusIsError);
  }
  if (msg) {
    importStatusTimer = setTimeout(() => {
      musicState.importStatus = '';
      musicState.importStatusIsError = false;
      const target = $('#music-import-status');
      if (target) {
        target.textContent = '';
        target.hidden = true;
        target.classList.remove('is-error');
      }
    }, 3600);
  }
}

export function openExternalCredit(url) {
  if (!url) return;
  if (window.mathglassDesktop?.openExternal) {
    window.mathglassDesktop.openExternal(url);
    return;
  }
  const tabsApi = (typeof browser !== 'undefined' && browser.tabs?.create)
    ? browser.tabs
    : (typeof chrome !== 'undefined' && chrome.tabs?.create ? chrome.tabs : null);
  if (tabsApi) {
    try { tabsApi.create({ url }); return; } catch { }
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}

function updateSeekVisualFill(seekEl, cur, maxVal) {
  if (!seekEl) return;
  const pct = maxVal > 0 ? clamp((cur / maxVal) * 100, 0, 100) : 0;
  seekEl.style?.setProperty?.('--music-seek-pct', `${pct.toFixed(2)}%`);
}

export function syncProgressUi() {
  const cur = (Number.isFinite(musicState.currentTime) && musicState.currentTime > 0) ? musicState.currentTime : 0;
  const dur = (Number.isFinite(musicState.duration) && musicState.duration > 0) ? musicState.duration : 0;
  const seekEl = $('#music-seek-slider');
  if (seekEl && !musicState.isSeeking) {
    const maxVal = dur > 0 ? Math.max(1, Math.round(dur)) : Math.max(100, Math.ceil(cur));
    const displayVal = (dur > 0 || cur > 0) ? Math.min(maxVal, Math.round(cur)) : 0;
    seekEl.max = String(maxVal);
    seekEl.value = String(displayVal);
    seekEl.disabled = !(dur > 0);
    updateSeekVisualFill(seekEl, dur > 0 ? cur : displayVal, maxVal);
  }
  const curLbl = $('#music-time-cur');
  const durLbl = $('#music-time-dur');
  if (curLbl) curLbl.textContent = formatTime(cur);
  if (durLbl) durLbl.textContent = dur > 0 ? formatTime(dur) : '--:--';
}

export function syncUi() {
  const tracks = getVisibleTracks();
  const safeIdx = normalizeTrackIndex(musicState.trackIndex, tracks.length);
  musicState.trackIndex = safeIdx;
  const track = tracks[safeIdx] || AMBIENT_TRACKS[0];
  const playing = Boolean(musicState.isPlaying);
  const waiting = Boolean(musicState.enabled && !playing && musicState.awaitingGesture);

  const headerBtn = $('#music-toggle');
  if (headerBtn) {
    headerBtn.classList.toggle('active', playing);
    headerBtn.classList.toggle('is-playing', playing);
    headerBtn.classList.toggle('is-waiting', waiting);
    headerBtn.setAttribute('aria-pressed', String(playing));
    const stateDesc = playing
      ? `Παίζει: ${track.title} — ${track.artist}`
      : (waiting ? 'Αναμονή κλικ/πλήκτρου για έναρξη μουσικής' : 'Μουσική περιβάλλοντος: Σε παύση');
    headerBtn.title = `${stateDesc} · Κλικ για χειρισμό · Alt+J Παύση/Συνέχεια`;
  }

  const badge = $('#music-status-badge');
  if (badge) {
    badge.classList.toggle('is-playing', playing);
    badge.classList.toggle('is-waiting', waiting);
    badge.textContent = playing ? 'Παίζει' : (waiting ? 'Έναρξη με κλικ' : 'Σε παύση');
  }

  const titleEl = $('#music-now-title');
  const artistEl = $('#music-now-artist');
  if (titleEl) titleEl.textContent = track.title;
  if (artistEl) artistEl.textContent = track.artist;

  const playBtn = $('#music-play-btn');
  if (playBtn) {
    const showPause = playing;
    playBtn.classList.toggle('is-playing', showPause);
    playBtn.setAttribute('aria-label', showPause ? 'Παύση μουσικής' : 'Αναπαραγωγή μουσικής');
    playBtn.title = showPause ? 'Παύση (Alt+J)' : 'Αναπαραγωγή (Alt+J)';
    const playIcon = playBtn.querySelector('.mg-music-icon-play');
    const pauseIcon = playBtn.querySelector('.mg-music-icon-pause');
    if (playIcon) {
      playIcon.toggleAttribute('hidden', showPause);
      playIcon.style.display = showPause ? 'none' : 'block';
    }
    if (pauseIcon) {
      pauseIcon.toggleAttribute('hidden', !showPause);
      pauseIcon.style.display = showPause ? 'block' : 'none';
    }
  }

  const shufBtn = $('#music-shuffle-btn');
  if (shufBtn) {
    shufBtn.classList.toggle('active', musicState.shuffle);
    shufBtn.setAttribute('aria-pressed', String(musicState.shuffle));
  }

  const loopOneBtn = $('#music-loop-one-btn');
  if (loopOneBtn) {
    loopOneBtn.classList.toggle('active', musicState.loopOne);
    loopOneBtn.setAttribute('aria-pressed', String(musicState.loopOne));
    loopOneBtn.title = musicState.loopOne
      ? 'Επανάληψη τρέχοντος κομματιού (ενεργή)'
      : 'Συνεχής αναπαραγωγή playlist';
  }

  const customOnlyBtn = $('#music-custom-only-btn');
  if (customOnlyBtn) {
    const hasCustom = getCustomTracks().length > 0;
    customOnlyBtn.hidden = !hasCustom;
    customOnlyBtn.classList.toggle('active', hasCustom && musicState.customOnly);
    customOnlyBtn.setAttribute('aria-pressed', String(hasCustom && musicState.customOnly));
  }

  const muteBtn = $('#music-mute-btn');
  const effMuted = musicState.muted || musicState.volume <= 0;
  if (muteBtn) {
    muteBtn.classList.toggle('active', effMuted);
    muteBtn.setAttribute('aria-pressed', String(effMuted));
    muteBtn.title = effMuted ? 'Κατάργηση σίγασης' : 'Σίγαση';
    const volOnIcon = muteBtn.querySelector('.mg-music-vol-on');
    const volOffIcon = muteBtn.querySelector('.mg-music-vol-off');
    if (volOnIcon) {
      volOnIcon.toggleAttribute('hidden', effMuted);
      volOnIcon.style.display = effMuted ? 'none' : 'block';
    }
    if (volOffIcon) {
      volOffIcon.toggleAttribute('hidden', !effMuted);
      volOffIcon.style.display = effMuted ? 'block' : 'none';
    }
  }

  const pct = Math.round(musicState.volume * 100);
  const volSlider = $('#music-vol-slider');
  const volVal = $('#music-vol-val');
  if (volSlider && Number(volSlider.value) !== pct) volSlider.value = String(pct);
  if (volVal) volVal.textContent = musicState.muted ? 'Σίγαση' : `${pct}%`;

  const trackButtons = document.querySelectorAll('#music-track-list .mg-music-track-item');
  trackButtons.forEach((btn, idx) => {
    const isCurrent = idx === musicState.trackIndex;
    btn.classList.toggle('is-current', isCurrent);
    btn.classList.toggle('is-playing', isCurrent && playing);
    btn.setAttribute('aria-current', isCurrent ? 'true' : 'false');
  });

  updateMediaSessionMetadata();
  syncProgressUi();
  notifyPopupState();
}

export function renderTrackList() {
  const tracks = getVisibleTracks();
  const listEl = $('#music-track-list');
  if (!listEl) return;
  listEl.innerHTML = tracks.map((track, idx) => {
    const safeTitle = escapeHtml(track.title);
    const safeArtist = escapeHtml(track.artist);
    const actionHtml = track.isCustom
      ? `<span class="mg-music-custom-badge">Δικό μου</span>
         <button type="button" class="mg-music-track-del" data-del-track-id="${escapeHtml(track.id)}" title="Αφαίρεση κομματιού" aria-label="Αφαίρεση ${safeTitle}">&times;</button>`
      : `<button type="button" class="mg-music-credit-btn" data-credit-url="${escapeHtml(track.creditUrl)}" title="Pixabay — ${safeArtist}" aria-label="Άνοιγμα σελίδας Pixabay για ${safeTitle}">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
            <polyline points="15 3 21 3 21 9"></polyline>
            <line x1="10" y1="14" x2="21" y2="3"></line>
          </svg>
        </button>`;
    return `
      <div class="mg-music-track-item" data-track-index="${idx}" data-track-id="${escapeHtml(track.id)}" role="button" tabindex="0" aria-current="false">
        <span class="mg-music-track-num" aria-hidden="true">${idx + 1}</span>
        <span class="mg-music-track-eq" aria-hidden="true"><span></span><span></span><span></span></span>
        <span class="mg-music-track-meta">
          <span class="mg-music-track-title">${safeTitle}</span>
          <span class="mg-music-track-artist">${safeArtist}</span>
        </span>
        ${actionHtml}
      </div>
    `;
  }).join('');
}

export function closeMusicPopup() {
  $('#music-popup')?.classList.remove('active');
}

export function isMusicPopupOpen() {
  return Boolean($('#music-popup')?.classList.contains('active'));
}

export function toggleMusicPopup(anchorEl = $('#music-toggle')) {
  const pop = $('#music-popup');
  if (!pop) return;
  if (pop.classList.contains('active')) {
    pop.classList.remove('active');
    notifyPopupState();
    return;
  }
  $('#settings-popup')?.classList.remove('active');
  $('#recent-popup')?.classList.remove('active');
  $('#panel-popup')?.classList.remove('active');
  $('#wallpaper-popup')?.classList.remove('active');
  positionPopup(pop, anchorEl || { left: Math.max(8, innerWidth - 330) });
  notifyPopupState();
}

export function toggleMusicFromPanel(anchorLeft) {
  const anchors = getPanelAnchors();
  const resolvedLeft = typeof anchorLeft === 'number' ? anchorLeft : anchors.musicLeft;
  if (typeof anchorLeft === 'number') anchors.musicLeft = anchorLeft;
  const anchor = typeof resolvedLeft === 'number'
    ? { left: resolvedLeft }
    : ($('#music-toggle') || { left: Math.max(8, innerWidth - 332) });
  toggleMusicPopup(anchor);
  const isOpen = isMusicPopupOpen();
  if (isOpen && window.parent !== window && typeof anchorLeft !== 'number' && typeof anchors.musicLeft !== 'number') {
    setPendingPopupAnchorSync('music', true);
    requestHostAnchors();
  } else {
    setPendingPopupAnchorSync('music', false);
  }
}

export function registerMusicUiHooks() {
  musicHooks.onSyncUi = syncUi;
  musicHooks.onSyncProgress = syncProgressUi;
  musicHooks.onRenderTrackList = renderTrackList;
  musicHooks.onSetImportStatus = setImportStatus;
}

export function bindPopupDomEvents(sig) {
  registerMusicUiHooks();

  const headerBtn = $('#music-toggle');
  if (headerBtn) {
    on(headerBtn, 'mousedown', e => e.preventDefault(), false, sig);
    on(headerBtn, 'click', e => {
      e.stopPropagation();
      toggleMusicPopup(headerBtn);
    }, false, sig);
  }

  const pop = $('#music-popup');
  if (pop) {
    on(pop, 'mousedown', e => {
      const btn = e.target?.closest?.('button, .mg-music-track-item');
      if (btn) e.preventDefault();
    }, false, sig);

    let dragDepth = 0;
    on(pop, 'dragenter', e => {
      e.preventDefault();
      dragDepth += 1;
      pop.classList.add('mg-music-drop-active');
    }, false, sig);
    on(pop, 'dragover', e => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    }, false, sig);
    on(pop, 'dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) pop.classList.remove('mg-music-drop-active');
    }, false, sig);
    on(pop, 'drop', e => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth = 0;
      pop.classList.remove('mg-music-drop-active');
      if (e.dataTransfer?.files?.length) {
        importCustomAudioFiles(e.dataTransfer.files);
      }
    }, false, sig);
  }

  const fileInput = $('#music-file-input');
  if (fileInput) {
    on(fileInput, 'change', () => {
      if (fileInput.files?.length) {
        importCustomAudioFiles(fileInput.files);
      }
      fileInput.value = '';
    }, false, sig);
  }

  on($('#music-add-btn'), 'click', e => {
    e.stopPropagation();
    $('#music-file-input')?.click();
  }, false, sig);

  on($('#music-custom-only-btn'), 'click', e => {
    e.stopPropagation();
    setMusicCustomOnly(!musicState.customOnly, true);
  }, false, sig);

  on($('#music-popup-close'), 'click', e => {
    e.stopPropagation();
    closeMusicPopup();
    window.__focusActiveEditor?.();
  }, false, sig);

  on($('#music-play-btn'), 'click', e => {
    e.stopPropagation();
    toggleMusicPlayPause();
  }, false, sig);

  on($('#music-prev-btn'), 'click', e => {
    e.stopPropagation();
    prevTrack();
  }, false, sig);

  on($('#music-next-btn'), 'click', e => {
    e.stopPropagation();
    nextTrack();
  }, false, sig);

  on($('#music-shuffle-btn'), 'click', e => {
    e.stopPropagation();
    toggleMusicShuffle();
  }, false, sig);

  on($('#music-loop-one-btn'), 'click', e => {
    e.stopPropagation();
    toggleMusicLoopOne();
  }, false, sig);

  on($('#music-mute-btn'), 'click', e => {
    e.stopPropagation();
    toggleMusicMuted();
  }, false, sig);

  const volSlider = $('#music-vol-slider');
  if (volSlider) {
    const startVol = () => { musicState.isVolumeDragging = true; };
    const endVol = () => { musicState.isVolumeDragging = false; };
    on(volSlider, 'pointerdown', startVol, false, sig);
    on(volSlider, 'mousedown', startVol, false, sig);
    on(volSlider, 'input', () => setMusicVolume(Number(volSlider.value) / 100, false), false, sig);
    on(volSlider, 'change', () => {
      endVol();
      setMusicVolume(Number(volSlider.value) / 100, true);
    }, false, sig);
    on(volSlider, 'pointerup', endVol, false, sig);
  }

  const seekEl = $('#music-seek-slider');
  if (seekEl) {
    const startSeek = () => { musicState.isSeeking = true; };
    const endSeek = () => {
      if (!musicState.isSeeking) return;
      musicState.isSeeking = false;
      const targetSec = Number(seekEl.value);
      if (Number.isFinite(targetSec)) {
        updateSeekVisualFill(seekEl, targetSec, Number(seekEl.max) || 1);
        seekTrack(targetSec);
      }
    };
    on(seekEl, 'pointerdown', startSeek, false, sig);
    on(seekEl, 'mousedown', startSeek, false, sig);
    on(seekEl, 'touchstart', startSeek, { passive: true }, sig);
    on(seekEl, 'input', () => {
      const targetSec = Number(seekEl.value);
      const maxVal = Number(seekEl.max) || 1;
      const curLbl = $('#music-time-cur');
      if (Number.isFinite(targetSec)) {
        updateSeekVisualFill(seekEl, targetSec, maxVal);
        if (curLbl) curLbl.textContent = formatTime(targetSec);
      }
    }, false, sig);
    on(seekEl, 'change', endSeek, false, sig);
    on(seekEl, 'pointerup', endSeek, false, sig);
    on(window, 'pointerup', endSeek, false, sig);
    on(window, 'pointercancel', endSeek, false, sig);
    on(window, 'mouseup', endSeek, false, sig);
  }

  const trackList = $('#music-track-list');
  if (trackList) {
    on(trackList, 'click', e => {
      e.stopPropagation();
      const delBtn = e.target?.closest?.('.mg-music-track-del');
      if (delBtn) {
        const trackId = delBtn.getAttribute('data-del-track-id');
        if (trackId) removeCustomTrackById(trackId);
        return;
      }
      const creditBtn = e.target?.closest?.('.mg-music-credit-btn');
      if (creditBtn) {
        openExternalCredit(creditBtn.getAttribute('data-credit-url'));
        return;
      }
      const item = e.target?.closest?.('.mg-music-track-item');
      if (!item) return;
      const idx = Number(item.getAttribute('data-track-index'));
      if (idx === musicState.trackIndex) {
        toggleMusicPlayPause();
      } else {
        selectTrack(idx, { autoplay: true, persistChoice: true });
      }
    }, false, sig);

    on(trackList, 'keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const item = e.target?.closest?.('.mg-music-track-item');
      if (!item) return;
      e.preventDefault();
      const idx = Number(item.getAttribute('data-track-index'));
      selectTrack(idx, { autoplay: true, persistChoice: true });
    }, false, sig);
  }

  on(document, 'click', e => {
    if (window.__isTutorialOpen?.() || e.target?.closest?.('#mg-tutorial-overlay')) return;
    if (!e.target?.closest?.('#music-toggle') && !e.target?.closest?.('#music-popup')) {
      closeMusicPopup();
    }
  }, false, sig);

  let resizeRaf = 0;
  const repositionMusic = () => {
    if (window.__isTutorialOpen?.()) return;
    const p = $('#music-popup');
    if (!p?.classList.contains('active')) return;
    const anchors = getPanelAnchors();
    repositionOpenPopup(p, {
      toggleSelector: '#music-toggle',
      fallbackAnchor: typeof anchors.musicLeft === 'number' ? { left: anchors.musicLeft } : null,
    });
  };
  on(window, 'resize', () => {
    repositionMusic();
    if (typeof requestAnimationFrame === 'function') {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        repositionMusic();
      });
    }
  }, false, sig);
  sig.addEventListener('abort', () => {
    if (resizeRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
    }
  }, { once: true });
}
