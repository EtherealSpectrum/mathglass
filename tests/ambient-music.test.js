import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Ambient playlist tracks live in /assets/music/ with clean filenames and match Pixabay attributions', async () => {
  const { AMBIENT_TRACKS } = await import('../js/popup/music/index.js');
  assert.equal(AMBIENT_TRACKS.length, 3);

  assert.deepEqual(
    AMBIENT_TRACKS.map(t => ({ title: t.title, artist: t.artist, src: t.src })),
    [
      {
        title: 'Ambient - Ambient Music',
        artist: 'leberch',
        src: 'assets/music/leberch-ambient-music.mp3',
      },
      {
        title: 'Ambient Space Background',
        artist: 'Universfield',
        src: 'assets/music/universfield-ambient-space-background.mp3',
      },
      {
        title: 'Space Ambient',
        artist: 'leberch',
        src: 'assets/music/leberch-space-ambient.mp3',
      },
    ]
  );

  for (const track of AMBIENT_TRACKS) {
    const filePath = path.join(ROOT, track.src);
    assert.ok(fs.existsSync(filePath), `Expected audio file at ${filePath}`);
    assert.ok(fs.statSync(filePath).size > 100000, `Expected non-empty MP3 for ${track.title}`);
    assert.ok(track.creditUrl.startsWith('https://pixabay.com/music/'));
  }

  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'music', 'custom')));
  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'wallpapers')));
});

test('server.js serves /assets and exposes music & wallpaper persistence endpoints before fallback HTML', () => {
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const apiMusicIdx = serverSrc.indexOf("'/api/assets/music'");
  const apiWpIdx = serverSrc.indexOf("'/api/assets/wallpapers'");
  const assetsStaticIdx = serverSrc.indexOf("app.use('/assets', express.static(");
  const publicDirsIdx = serverSrc.indexOf('PUBLIC_STATIC_DIRS');
  const fallbackIdx = serverSrc.lastIndexOf('res.sendFile(POPUP_HTML_PATH)');

  assert.ok(apiMusicIdx !== -1 && apiWpIdx !== -1, 'Expected /api/assets/* endpoints in server.js');
  assert.ok(assetsStaticIdx !== -1 && publicDirsIdx !== -1 && fallbackIdx !== -1);
  assert.equal(serverSrc.includes('express.static(__dirname'), false, 'Must not expose repository root via express.static');
  assert.ok(apiMusicIdx < assetsStaticIdx && assetsStaticIdx < fallbackIdx);
});

test('Ambient music UI, header buttons (standalone + floating panel), shortcuts, and defaults are wired cleanly', async () => {
  const { KEYS, DEFAULTS } = await import('../js/core/constants.js');
  const { parseAudioFilename, isAcceptedAudioFile } = await import('../js/popup/music/index.js');
  assert.equal(DEFAULTS.ambientMusicEnabled, false);
  assert.equal(DEFAULTS.ambientMusicTrack, 0);
  assert.equal(DEFAULTS.ambientMusicVolume, 0.3);
  assert.equal(DEFAULTS.ambientMusicCustomOnly, false);
  assert.ok(KEYS.ambientMusicEnabled);
  assert.ok(KEYS.ambientMusicTrack);
  assert.ok(KEYS.ambientMusicVolume);
  assert.ok(KEYS.ambientMusicCustomOnly);

  assert.deepEqual(parseAudioFilename('Einaudi - Nuvole_Bianche.mp3'), {
    artist: 'Einaudi',
    title: 'Nuvole Bianche',
  });
  assert.deepEqual(parseAudioFilename('focus_rain_loop.ogg'), {
    artist: 'Τοπικό αρχείο',
    title: 'focus rain loop',
  });

  assert.equal(isAcceptedAudioFile({ name: 'song.mp3', type: 'audio/mpeg' }), true);
  assert.equal(isAcceptedAudioFile({ name: 'track.flac', type: '' }), true);
  assert.equal(isAcceptedAudioFile({ name: 'photo.png', type: 'image/png' }), false);

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  for (const id of [
    'music-popup',
    'music-play-btn',
    'music-prev-btn',
    'music-next-btn',
    'music-shuffle-btn',
    'music-loop-one-btn',
    'music-mute-btn',
    'music-vol-slider',
    'music-seek-slider',
    'music-track-list',
    'music-add-btn',
    'music-custom-only-btn',
    'music-file-input',
  ]) {
    assert.ok(popupHtml.includes(`id="${id}"`), `Expected #${id} in popup.html`);
  }
  for (const removedId of [
    'settings-music-toggle',
    'settings-music-track',
    'settings-music-add-btn',
    'settings-music-vol-slider',
  ]) {
    assert.ok(!popupHtml.includes(`id="${removedId}"`), `Expected #${removedId} to be removed from popup.html`);
  }

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('id="music-toggle"'));
  assert.ok(mainSrc.includes('ambientMusic.init(ac)'));

  const floatingSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  assert.ok(floatingSrc.includes("action: 'toggle-music'"));
  assert.ok(floatingSrc.includes("action: 'toggle-wallpaper'"));
  assert.ok(floatingSrc.includes('lfp-music-eq'));
  assert.ok(floatingSrc.includes("classList.toggle('is-playing'"));

  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'bridge.js'), 'utf8');
  assert.ok(bridgeSrc.includes("case 'toggle-music'"));
  assert.ok(bridgeSrc.includes("case 'toggle-wallpaper'"));

  const styleCss = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
  assert.ok(styleCss.includes('overflow-x: auto;'), 'Expected .standalone-header not to clip buttons');

  const dispatchSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'dispatch.js'), 'utf8');
  assert.ok(dispatchSrc.includes('window.__toggleAmbientMusic?.()'));
  assert.ok(dispatchSrc.includes('window.__nextAmbientTrack?.()'));

  const shortcutsIndexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'index.js'), 'utf8');
  assert.ok(shortcutsIndexSrc.includes('#music-popup'));
});

test('Alt+Enter and AltGr+Enter fullscreen detection works cleanly and excludes Ctrl+Enter', async () => {
  const { isAltEnterShortcut, isAltGrModifier } = await import('../js/popup/shortcuts/index.js');

  assert.equal(isAltEnterShortcut({ code: 'Enter', key: 'Enter', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false }), true);
  assert.equal(isAltEnterShortcut({ code: 'NumpadEnter', key: 'Enter', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false }), true);
  // Windows/Linux AltGr synthesizes ctrlKey + altKey
  assert.equal(isAltEnterShortcut({ code: 'Enter', key: 'Enter', altKey: true, ctrlKey: true, metaKey: false, shiftKey: false }), true);
  assert.equal(isAltEnterShortcut({ code: 'Enter', key: 'Enter', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, getModifierState: m => m === 'AltGraph' }), true);
  assert.equal(isAltGrModifier({ code: 'Enter', key: 'Enter', altKey: true, ctrlKey: true, metaKey: false }), true);

  // Plain Ctrl+Enter and Shift+Alt+Enter must not trigger fullscreen
  assert.equal(isAltEnterShortcut({ code: 'Enter', key: 'Enter', altKey: false, ctrlKey: true, metaKey: false, shiftKey: false }), false);
  assert.equal(isAltEnterShortcut({ code: 'Enter', key: 'Enter', altKey: true, ctrlKey: false, metaKey: false, shiftKey: true }), false);
  assert.equal(isAltEnterShortcut({ code: 'Enter', key: 'Enter', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), false);

  const desktopMain = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8');
  assert.ok(desktopMain.includes('altGrKey: Boolean(input.control && input.alt)'));
});

test('Desktop and mobile bundles stay synced with root web files and built-in music assets', () => {
  for (const rel of [
    'popup.html',
    'ai-ocr-guide.html',
    'busytex-runner.html',
    'THIRD-PARTY-LICENSES.txt',
    'assets/music/leberch-ambient-music.mp3',
    'assets/music/universfield-ambient-space-background.mp3',
    'assets/music/leberch-space-ambient.mp3',
    'css/style.css',
    'css/blur-and-phpbb-patch.css',
    'css/v350-additions.css',
    'css/mobile-keyboard.css',
    'css/web-browser.css',
    'css/export-preview.css',
    'css/ambient-music.css',
    'css/wallpaper.css',
    'js/ai-ocr-guide.js',
    'js/core/constants.js',
    'js/core/media-store.js',
    'js/content/floating-panel.js',
    'js/popup/ai-ocr/index.js',
    'js/popup/main.js',
    'js/popup/bridge.js',
    'js/popup/music/index.js',
    'js/popup/music/player.js',
    'js/popup/music/tracks.js',
    'js/popup/music/ui.js',
    'js/popup/wallpaper/index.js',
    'js/popup/wallpaper/presets.js',
    'js/popup/wallpaper/renderer.js',
    'js/popup/settings/index.js',
    'js/popup/settings/adaptive-theme.js',
    'js/popup/settings/visuals.js',
    'js/popup/settings/defaults.js',
    'js/popup/toolbar/popups.js',
    'js/popup/toolbar/position.js',
    'js/popup/shortcuts/dispatch.js',
    'js/popup/shortcuts/hints.js',
    'js/popup/shortcuts/index.js',
  ]) {
    const rootBuf = fs.readFileSync(path.join(ROOT, rel));
    const desktopBuf = fs.readFileSync(path.join(ROOT, 'desktop', '.bundle', 'web', rel));
    const mobileBuf = fs.readFileSync(path.join(ROOT, 'mobile', 'www', rel));
    assert.ok(desktopBuf.equals(rootBuf), `desktop/.bundle/web out of sync for ${rel}`);
    assert.ok(mobileBuf.equals(rootBuf), `mobile/www out of sync for ${rel}`);
  }
});

test('Extension ambient music runs as a single synchronized offscreen host shared across all panels', async () => {
  const vm = await import('node:vm');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.ok(manifest.permissions.includes('offscreen'), 'manifest.json must request offscreen permission');
  assert.ok(fs.existsSync(path.join(ROOT, 'offscreen.html')), 'offscreen.html must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'js', 'offscreen-music.js')), 'js/offscreen-music.js must exist');

  const inlineSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-inline.js'), 'utf8');
  assert.ok(inlineSrc.includes("action: 'toggle-music'"));
  assert.ok(inlineSrc.includes("action: 'toggle-wallpaper'"));
  assert.ok(inlineSrc.includes('mgi-music-eq'));

  const playerSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'player.js'), 'utf8');
  assert.ok(playerSrc.includes('if (isExtensionMusicClient()) return null;'), 'Client panels must never spawn local <audio>');
  assert.ok(playerSrc.includes('if (isExtensionMusicClient()) return;'), 'Client panels must not overwrite mediaSession');

  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');
  const inlineSteps = getAllStepDefinitions({ isDesktop: false, isMobile: false, isExtension: true, isInline: true });
  const inlineWpStep = inlineSteps.find(s => s.id === 'wallpaper-background');
  const inlineMuStep = inlineSteps.find(s => s.id === 'ambient-music');
  const inlineSettingsStep = inlineSteps.find(s => s.id === 'header-settings-recent');
  assert.ok(inlineWpStep && inlineWpStep.body.includes('βαθμό θολώματος'));
  assert.ok(inlineMuStep && inlineMuStep.body.includes('συγχρονίζεται'));
  assert.equal(inlineSettingsStep.body.includes('θόλωμα'), false, 'Inline Settings tutorial must not mention blur slider');

  // Verify background.js port hub creates only 1 offscreen document and syncs multiple panels
  const bgSrc = fs.readFileSync(path.join(ROOT, 'js', 'background.js'), 'utf8');
  const connectListeners = [];
  const createdDocs = [];
  let closedDocs = 0;

  const makePortPair = name => {
    const serverMsg = [];
    const serverDisc = [];
    const clientMsg = [];
    const clientDisc = [];
    const serverPort = {
      name,
      onMessage: { addListener: fn => serverMsg.push(fn) },
      onDisconnect: { addListener: fn => serverDisc.push(fn) },
      postMessage: msg => clientMsg.forEach(fn => fn(msg)),
    };
    const clientPort = {
      name,
      onMessage: { addListener: fn => clientMsg.push(fn) },
      onDisconnect: { addListener: fn => clientDisc.push(fn) },
      postMessage: msg => serverMsg.forEach(fn => fn(msg)),
      disconnect: () => serverDisc.forEach(fn => fn()),
    };
    return { serverPort, clientPort };
  };

  let hostPair = null;
  const fakeChrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onConnect: { addListener: fn => connectListeners.push(fn) },
      onMessage: { addListener() {} },
      getContexts: async () => (hostPair ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []),
    },
    offscreen: {
      createDocument: async opts => {
        createdDocs.push(opts);
        hostPair = makePortPair('mathglass-music-host');
        connectListeners.forEach(fn => fn(hostPair.serverPort));
      },
      closeDocument: async () => {
        closedDocs++;
        hostPair = null;
      },
    },
    sidePanel: { setPanelBehavior: async () => {}, setOptions: async () => {} },
    action: { onClicked: { addListener() {} } },
    tabs: { query: async () => [] },
    windows: { onRemoved: { addListener() {} } },
  };

  vm.runInNewContext(bgSrc, {
    chrome: fakeChrome,
    setTimeout,
    clearTimeout,
    URL,
    console,
  });

  const panelA = makePortPair('mathglass-music-client');
  const panelB = makePortPair('mathglass-music-client');
  const panelAReceived = [];
  const panelBReceived = [];
  const hostReceived = [];
  panelA.clientPort.onMessage.addListener(m => panelAReceived.push(m));
  panelB.clientPort.onMessage.addListener(m => panelBReceived.push(m));

  connectListeners.forEach(fn => fn(panelA.serverPort));
  await new Promise(r => setTimeout(r, 20));
  hostPair.clientPort.onMessage.addListener(m => hostReceived.push(m));

  connectListeners.forEach(fn => fn(panelB.serverPort));
  await new Promise(r => setTimeout(r, 20));

  assert.equal(createdDocs.length, 1, 'Connecting multiple panels must create only ONE offscreen audio document');
  assert.equal(createdDocs[0].url, 'offscreen.html');

  // Panel A sends next-track command -> reaches single host
  panelA.clientPort.postMessage({ type: 'music-cmd', cmd: 'next' });
  assert.ok(hostReceived.some(m => m.cmd === 'next'));

  // Host broadcasts state -> both Panel A and Panel B receive synchronized state
  hostPair.clientPort.postMessage({
    type: 'music-state',
    state: { enabled: true, trackIndex: 1, activeTrackId: 'ambient-space-background', volume: 0.4, muted: false, shuffle: false, loopOne: false, customOnly: false, isPlaying: true, awaitingGesture: false, currentTime: 12, duration: 120 },
    customTracks: [],
  });
  assert.equal(panelAReceived.at(-1)?.state?.trackIndex, 1);
  assert.equal(panelBReceived.at(-1)?.state?.isPlaying, true);

  // Closing Panel A while Panel B remains open must NOT pause or close offscreen doc
  panelA.clientPort.disconnect();
  await new Promise(r => setTimeout(r, 700));
  assert.equal(closedDocs, 0);
  assert.equal(hostReceived.some(m => m.cmd === 'client-count' && m.clientCount === 0), false);

  // Closing last panel while music enabled pauses host (after 600ms) and keeps offscreen warm for zero-gesture resume
  panelB.clientPort.disconnect();
  await new Promise(r => setTimeout(r, 700));
  assert.ok(hostReceived.some(m => m.cmd === 'client-count' && m.clientCount === 0));
  await new Promise(r => setTimeout(r, 1600));
  assert.equal(closedDocs, 0);

  // When music is disabled and last panel closes, offscreen doc IS closed after 1500ms
  const panelC = makePortPair('mathglass-music-client');
  connectListeners.forEach(fn => fn(panelC.serverPort));
  await new Promise(r => setTimeout(r, 20));
  hostPair.clientPort.postMessage({
    type: 'music-state',
    state: { enabled: false, trackIndex: 1, activeTrackId: 'ambient-space-background', volume: 0.4, muted: false, shuffle: false, loopOne: false, customOnly: false, isPlaying: false, awaitingGesture: false, currentTime: 0, duration: 120 },
    customTracks: [],
  });
  panelC.clientPort.disconnect();
  await new Promise(r => setTimeout(r, 2300));
  assert.equal(closedDocs, 1);
});

test('Ambient music stays off on fresh boot/pause, activates on onboarding, and resumes from saved position if closed while playing', async () => {
  const vm = await import('node:vm');
  const constantsSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'constants.js'), 'utf8');
  assert.ok(constantsSrc.includes('ambientMusicEnabled: false'));
  assert.ok(constantsSrc.includes("ambientMusicPosition:    'latex_ambient_music_position'"));

  const musicIndexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'index.js'), 'utf8');
  assert.ok(musicIndexSrc.includes('export async function startOnboardingMusic()'));
  assert.ok(musicIndexSrc.includes('export function stopOnboardingMusic()'));
  assert.ok(musicIndexSrc.includes('export function completeOnboardingMusic()'));
  assert.equal(musicIndexSrc.includes('autoplay: DEFAULTS.ambientMusicEnabled'), false, 'resetAmbientMusicDefaults must not autoplay');

  const musicUiSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'ui.js'), 'utf8');
  assert.equal(musicUiSrc.includes('attemptPlay()'), false, 'Opening the music popup must not auto-start music');

  const onboardingSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'onboarding', 'index.js'), 'utf8');
  assert.ok(onboardingSrc.includes('startOnboardingMusic'));
  assert.ok(onboardingSrc.includes('completeOnboardingMusic'));
  assert.equal(onboardingSrc.includes('stopOnboardingMusic'), false, 'Skipping or finishing onboarding must NOT stop onboarding music');
  assert.ok(onboardingSrc.indexOf('if (isInline)') < onboardingSrc.indexOf('startOnboardingMusic()'));
  assert.ok(onboardingSrc.indexOf('if (!isFirst || ac.signal.aborted)') < onboardingSrc.indexOf('startOnboardingMusic()'));

  const datasetChooserSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'tutorial', 'dataset-chooser.js'), 'utf8');
  assert.equal(datasetChooserSrc.includes('setTimeout(skipCb'), false, 'Skipping dataset onboarding must invoke skip callback immediately without timer deferral');
  assert.equal(datasetChooserSrc.includes('setTimeout(completeCb'), false, 'Completing dataset onboarding must invoke completion callback immediately without timer deferral');
  assert.ok(musicIndexSrc.includes('onboardingCompletedPending'), 'Fast onboarding close before music init completes must persist and resume music');

  const playerSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'player.js'), 'utf8');
  assert.equal(playerSrc.includes('#mg-oobe-skip'), false, 'Onboarding skip clicks must not be blocked from unlocking audio');
  assert.ok(playerSrc.includes("closest?.('#music-play-btn')"), 'Play button must not double-toggle via gesture unlock + click');

  const desktopMain = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8');
  assert.ok(desktopMain.includes("'autoplay-policy', 'no-user-gesture-required'"));

  let rawOffscreenSrc = fs.readFileSync(path.join(ROOT, 'js', 'offscreen-music.js'), 'utf8');
  rawOffscreenSrc = rawOffscreenSrc
    .replace(/import[\s\S]*?from '\.\/popup\/music\/tracks\.js';\n/, '')
    .replace(/import \{ KEYS, DEFAULTS \} from '\.\/core\/constants\.js';/, '')
    .replace(/import \{ clamp \} from '\.\/core\/dom\.js';/, '')
    .replace(/import \{ listCustomTracks, saveCustomTrack, deleteCustomTrack \} from '\.\/core\/media-store\.js';/, '');

  const { KEYS, DEFAULTS } = await import('../js/core/constants.js');
  const { AMBIENT_TRACKS, normalizeVolume, normalizeTrackIndex } = await import('../js/popup/music/tracks.js');
  const { clamp } = await import('../js/core/dom.js');

  const bootOffscreenHost = async initialStorage => {
    let hostMessageListener = null;
    const hostPosted = [];
    const storageData = { ...initialStorage };
    let playCalls = 0;
    let lastAudio = null;

    class FakeAudio {
      constructor() {
        this.paused = true;
        this.volume = 0.3;
        this.muted = false;
        this.currentTime = 0;
        this.duration = 210;
        this.readyState = 0;
        this.listeners = new Map();
        lastAudio = this;
      }
      addEventListener(ev, fn) { this.listeners.set(ev, fn); }
      emit(ev) { this.listeners.get(ev)?.(); }
      load() {}
      play() {
        playCalls++;
        this.paused = false;
        this.emit('playing');
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
        this.emit('pause');
      }
    }

    const fakePort = {
      onMessage: { addListener: fn => { hostMessageListener = fn; } },
      onDisconnect: { addListener() {} },
      postMessage: m => hostPosted.push(m),
    };

    vm.runInNewContext(rawOffscreenSrc, {
      KEYS,
      DEFAULTS,
      AMBIENT_TRACKS,
      normalizeVolume,
      normalizeTrackIndex,
      clamp,
      listCustomTracks: async () => [],
      saveCustomTrack: async () => true,
      deleteCustomTrack: async () => true,
      Audio: FakeAudio,
      navigator: {},
      chrome: {
        runtime: {
          connect: () => fakePort,
          onMessage: { addListener() {} },
          getURL: p => p,
        },
        storage: {
          local: {
            get: (_keys, cb) => cb({ ...storageData }),
            set: obj => Object.assign(storageData, obj),
          },
        },
      },
      setTimeout,
      clearTimeout,
      URL,
      Blob,
      atob: s => Buffer.from(s, 'base64').toString('binary'),
    });

    await new Promise(r => setTimeout(r, 20));
    return {
      send: hostMessageListener,
      hostPosted,
      storageData,
      getPlayCalls: () => playCalls,
      getAudio: () => lastAudio,
    };
  };

  // 1. Fresh install (empty storage): must NEVER auto-play on boot, client-hello, reset-defaults, or apply-snapshot
  const fresh = await bootOffscreenHost({});
  assert.equal(fresh.getPlayCalls(), 0);
  await fresh.send({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  assert.equal(fresh.getPlayCalls(), 0, 'Fresh install client-hello must NOT auto-start playback');
  await fresh.send({ type: 'music-cmd', cmd: 'reset-defaults' });
  assert.equal(fresh.getPlayCalls(), 0, 'reset-defaults must NOT auto-start playback');
  await fresh.send({ type: 'music-cmd', cmd: 'apply-snapshot', prefs: { enabled: true, track: 1, volume: 0.5 }, shouldPersist: true });
  assert.equal(fresh.getPlayCalls(), 0, 'apply-snapshot must NOT auto-start playback');

  // 2. User manually starts playback, seeks/plays to 74.5s, and closes panel -> position & enabled saved
  await fresh.send({ type: 'music-cmd', cmd: 'set-enabled', enabled: true, persist: true });
  assert.equal(fresh.getPlayCalls(), 1);
  fresh.getAudio().readyState = 1;
  fresh.getAudio().emit('loadedmetadata');
  fresh.getAudio().currentTime = 74.5;
  fresh.getAudio().emit('timeupdate');

  // Panel closes -> clientCount: 0 saves active state and exact timestamp
  await fresh.send({ type: 'music-cmd', cmd: 'client-count', clientCount: 0 });
  assert.equal(fresh.storageData[KEYS.ambientMusicEnabled], true);
  assert.equal(fresh.storageData[KEYS.ambientMusicPosition], 74.5);

  // 3. Later, a fresh offscreen host boots from that saved storage and panel connects -> resumes at 74.5s!
  const reopened = await bootOffscreenHost(fresh.storageData);
  assert.equal(reopened.getPlayCalls(), 0, 'Waits for panel connect before playing');
  await reopened.send({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  assert.equal(reopened.getPlayCalls(), 1, 'Reopening panel after closing while playing must resume playback');
  reopened.getAudio().emit('loadedmetadata');
  assert.equal(reopened.getAudio().currentTime, 74.5, 'Must resume from exact saved timestamp');

  // 4. Onboarding music + skip -> persist-enabled even before playing resolves, then resumes on reopen
  const onboarded = await bootOffscreenHost({});
  await onboarded.send({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  onboarded.getAudio().play = () => Promise.reject(Object.assign(new Error('abort'), { name: 'AbortError' }));
  await onboarded.send({ type: 'music-cmd', cmd: 'set-enabled', enabled: true, persist: false });
  await onboarded.send({ type: 'music-cmd', cmd: 'persist-enabled' });
  assert.equal(onboarded.storageData[KEYS.ambientMusicEnabled], true, 'persist-enabled during onboarding skip must persist playback even if audio is still starting');
  // AbortError retry must NOT stall in awaitingGesture and should succeed on retry
  onboarded.getAudio().play = function () {
    this.paused = false;
    this.emit('playing');
    return Promise.resolve();
  };
  await new Promise(r => setTimeout(r, 120));
  const lastState = onboarded.hostPosted.filter(m => m.type === 'music-state').at(-1);
  assert.equal(lastState?.state?.isPlaying, true, 'AbortError on startup/reopen must retry automatically');
  assert.equal(lastState?.state?.awaitingGesture, false);

  // 5. If user explicitly pauses at 74.5s BEFORE closing panel -> reopening stays paused at 74.5s, then Play resumes from 74.5s!
  await reopened.send({ type: 'music-cmd', cmd: 'set-enabled', enabled: false, persist: true });
  await reopened.send({ type: 'music-cmd', cmd: 'client-count', clientCount: 0 });
  assert.equal(reopened.storageData[KEYS.ambientMusicEnabled], false);
  assert.equal(reopened.storageData[KEYS.ambientMusicPosition], 74.5, 'Pausing and closing must preserve paused timestamp');

  const reopenedAfterPause = await bootOffscreenHost(reopened.storageData);
  await reopenedAfterPause.send({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  assert.equal(reopenedAfterPause.getPlayCalls(), 0, 'Paused music must stay paused when reopening panel later');
  reopenedAfterPause.getAudio().emit('loadedmetadata');
  assert.equal(reopenedAfterPause.getAudio().currentTime, 74.5, 'Reopened paused audio must stay cued to paused timestamp');

  await reopenedAfterPause.send({ type: 'music-cmd', cmd: 'set-enabled', enabled: true, persist: true });
  assert.equal(reopenedAfterPause.getPlayCalls(), 1, 'Pressing play after reopen must resume playback');
  reopenedAfterPause.getAudio().emit('loadedmetadata');
  assert.equal(reopenedAfterPause.getAudio().currentTime, 74.5, 'Pressing play after reopen must resume from paused timestamp rather than resetting to 0');

  // 6. Paused reopen when Chromium leaves currentTime=0 at loadedmetadata and fires premature timeupdate before canplay/seeked
  const deferredHost = await bootOffscreenHost({
    [KEYS.ambientMusicEnabled]: false,
    [KEYS.ambientMusicTrack]: 0,
    [KEYS.ambientMusicPosition]: 74.5,
  });
  await deferredHost.send({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  const defAudio = deferredHost.getAudio();
  defAudio.readyState = 1;
  defAudio.currentTime = 0;
  defAudio.emit('loadedmetadata');
  assert.equal(defAudio.currentTime, 74.5);
  // Simulate browser dropping currentTime back to 0 during seek buffering and firing premature timeupdate
  defAudio.currentTime = 0;
  defAudio.emit('timeupdate');
  assert.equal(deferredHost.hostPosted.filter(m => m.type === 'music-progress').at(-1)?.currentTime, 74.5, 'Premature timeupdate before readyState>=2 must not wipe paused position to 0');
  assert.equal(defAudio.currentTime, 74.5);
  // Resolve buffering on canplay/seeked while still paused, close client, and confirm 74.5 stays persisted
  defAudio.readyState = 3;
  defAudio.currentTime = 74.5;
  defAudio.emit('canplay');
  defAudio.emit('seeked');
  await deferredHost.send({ type: 'music-cmd', cmd: 'client-count', clientCount: 0 });
  assert.equal(deferredHost.storageData[KEYS.ambientMusicEnabled], false);
  assert.equal(deferredHost.storageData[KEYS.ambientMusicPosition], 74.5);

  // Seeking explicitly to 0 while paused must persist 0
  await deferredHost.send({ type: 'music-cmd', cmd: 'seek', time: 0 });
  assert.equal(deferredHost.storageData[KEYS.ambientMusicPosition], 0);
});

test('Background hub keeps music progress snapshot aligned with music-state and clears snapshots when closing offscreen doc', async () => {
  const vm = await import('node:vm');
  const bgSrc = fs.readFileSync(path.join(ROOT, 'js', 'background.js'), 'utf8');
  const connectListeners = [];

  const makePortPair = name => {
    const serverMsg = [];
    const serverDisc = [];
    const clientMsg = [];
    const serverPort = {
      name,
      onMessage: { addListener: fn => serverMsg.push(fn) },
      onDisconnect: { addListener: fn => serverDisc.push(fn) },
      postMessage: msg => clientMsg.forEach(fn => fn(msg)),
    };
    const clientPort = {
      name,
      onMessage: { addListener: fn => clientMsg.push(fn) },
      onDisconnect: { addListener() {} },
      postMessage: msg => serverMsg.forEach(fn => fn(msg)),
      disconnect: () => serverDisc.forEach(fn => fn()),
    };
    return { serverPort, clientPort };
  };

  let hostPair = null;
  const fakeChrome = {
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onConnect: { addListener: fn => connectListeners.push(fn) },
      onMessage: { addListener() {} },
      getContexts: async () => (hostPair ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []),
    },
    offscreen: {
      createDocument: async () => {
        hostPair = makePortPair('mathglass-music-host');
        connectListeners.forEach(fn => fn(hostPair.serverPort));
      },
      closeDocument: async () => {
        hostPair = null;
      },
    },
    sidePanel: { setPanelBehavior: async () => {}, setOptions: async () => {} },
    action: { onClicked: { addListener() {} } },
    tabs: { query: async () => [] },
    windows: { onRemoved: { addListener() {} } },
  };

  vm.runInNewContext(bgSrc, { chrome: fakeChrome, setTimeout, clearTimeout, URL, console });

  const panelA = makePortPair('mathglass-music-client');
  connectListeners.forEach(fn => fn(panelA.serverPort));
  await new Promise(r => setTimeout(r, 20));

  hostPair.clientPort.postMessage({ type: 'music-progress', currentTime: 10, duration: 210 });
  hostPair.clientPort.postMessage({
    type: 'music-state',
    state: { enabled: false, trackIndex: 0, activeTrackId: 'ambient-ambient-music', volume: 0.3, muted: false, shuffle: false, loopOne: false, customOnly: false, isPlaying: false, awaitingGesture: false, currentTime: 74.5, duration: 210 },
    customTracks: [],
  });

  // Panel B connects after host paused at 74.5s -> initial progress snapshot must match 74.5 (not stale 10)
  const panelB = makePortPair('mathglass-music-client');
  const panelBMsgs = [];
  panelB.clientPort.onMessage.addListener(m => panelBMsgs.push(m));
  connectListeners.forEach(fn => fn(panelB.serverPort));
  assert.equal(panelBMsgs.find(m => m.type === 'music-progress')?.currentTime, 74.5);

  // Close all panels while paused -> after 2.2s offscreen closes and snapshots reset
  panelA.clientPort.disconnect();
  panelB.clientPort.disconnect();
  await new Promise(r => setTimeout(r, 2250));

  const panelC = makePortPair('mathglass-music-client');
  const panelCMsgs = [];
  panelC.clientPort.onMessage.addListener(m => panelCMsgs.push(m));
  connectListeners.forEach(fn => fn(panelC.serverPort));
  assert.equal(panelCMsgs.some(m => m.type === 'music-progress'), false, 'Stale progress snapshot must be cleared after offscreen close');
});

test('Web standalone ambient music remembers paused position across page reloads and page navigation', async () => {
  const lsMap = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const createdAudios = [];

  class FakeWebAudio {
    constructor() {
      this.paused = true;
      this.volume = 0.3;
      this.muted = false;
      this.currentTime = 0;
      this.duration = 210;
      this.readyState = 0;
      this.seeking = false;
      this.preload = 'metadata';
      this.src = '';
      this.listeners = new Map();
      createdAudios.push(this);
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }
    removeEventListener(ev, fn) {
      const list = this.listeners.get(ev);
      if (list) this.listeners.set(ev, list.filter(f => f !== fn));
    }
    emit(ev) {
      for (const fn of (this.listeners.get(ev) || []).slice()) fn();
    }
    load() {}
    play() {
      this.paused = false;
      this.emit('playing');
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      this.emit('pause');
    }
  }

  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    Audio: globalThis.Audio,
    location: globalThis.location,
  };

  const resetDomListeners = () => {
    winListeners.clear();
    docListeners.clear();
  };

  globalThis.localStorage = {
    getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => { lsMap.set(k, String(v)); },
    removeItem: k => { lsMap.delete(k); },
  };
  globalThis.window = {
    location: new URL('http://127.0.0.1:3000/popup.html'),
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = winListeners.get(ev);
      if (list) winListeners.set(ev, list.filter(f => f !== fn));
    },
    dispatch: ev => {
      for (const fn of (winListeners.get(ev) || []).slice()) fn({ type: ev });
    },
  };
  globalThis.location = globalThis.window.location;
  globalThis.document = {
    hidden: false,
    documentElement: {
      getAttribute: () => null,
      classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
    },
    body: { classList: { contains: () => false, toggle() {}, add() {}, remove() {} } },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (ev, fn) => {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = docListeners.get(ev);
      if (list) docListeners.set(ev, list.filter(f => f !== fn));
    },
  };
  globalThis.Audio = FakeWebAudio;

  try {
    const musicMod = await import(`../js/popup/music/index.js?webtest=${Date.now()}`);
    const playerMod = await import('../js/popup/music/player.js');
    const tracksMod = await import('../js/popup/music/tracks.js');
    const { KEYS } = await import('../js/core/constants.js');

    // Page 1: start playback, advance to 83.2s, pause
    const ac1 = new AbortController();
    await musicMod.init(ac1);
    musicMod.setMusicEnabled(true, true);
    await new Promise(r => setTimeout(r, 10));
    const audio1 = createdAudios.at(-1);
    audio1.readyState = 3;
    audio1.currentTime = 83.2;
    audio1.emit('timeupdate');
    musicMod.setMusicEnabled(false, true);
    assert.equal(lsMap.get(KEYS.ambientMusicEnabled), 'false');
    assert.equal(Number(lsMap.get(KEYS.ambientMusicPosition)), 83.2);

    // Refresh / navigate away while paused
    globalThis.window.dispatch('pagehide');
    ac1.abort();
    resetDomListeners();

    // Page 2 (fresh page boot after refresh): stays paused at 83.2s even if audio resets time at loadedmetadata
    const ac2 = new AbortController();
    await musicMod.init(ac2);
    const audio2 = createdAudios.at(-1);
    assert.notEqual(audio2, audio1);
    assert.equal(audio2.paused, true);
    assert.equal(tracksMod.musicState.currentTime, 83.2);
    assert.equal(audio2.preload, 'auto');

    audio2.readyState = 1;
    audio2.currentTime = 0;
    audio2.emit('loadedmetadata');
    assert.equal(audio2.currentTime, 83.2);
    audio2.currentTime = 0;
    audio2.emit('timeupdate');
    assert.equal(audio2.currentTime, 83.2, 'Premature timeupdate must restore paused seek position');

    // Refresh Page 2 -> Page 3 BEFORE seek completes (audio still at readyState 1): position 83.2 MUST survive!
    globalThis.window.dispatch('pagehide');
    ac2.abort();
    resetDomListeners();
    assert.equal(Number(lsMap.get(KEYS.ambientMusicPosition)), 83.2);

    const ac3 = new AbortController();
    await musicMod.init(ac3);
    const audio3 = createdAudios.at(-1);
    assert.equal(audio3.paused, true);
    assert.equal(tracksMod.musicState.currentTime, 83.2);

    // Press Play -> resumes from 83.2s
    musicMod.setMusicEnabled(true, true);
    await new Promise(r => setTimeout(r, 10));
    audio3.readyState = 3;
    audio3.emit('canplay');
    assert.equal(audio3.currentTime, 83.2);
    assert.equal(playerMod.getAudioEl(), audio3);
    ac3.abort();
  } finally {
    globalThis.window = prevGlobals.window;
    globalThis.document = prevGlobals.document;
    globalThis.localStorage = prevGlobals.localStorage;
    globalThis.Audio = prevGlobals.Audio;
    globalThis.location = prevGlobals.location;
  }
});

test('server.js serves /assets/music/* with Accept-Ranges and revalidating Cache-Control for seeking', async () => {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const srvPath = path.join(ROOT, 'server.js');
  delete req.cache[req.resolve(srvPath)];
  const { app } = req(srvPath);
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/assets/music/leberch-ambient-music.mp3`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.ok(res.headers.get('etag'));
    assert.equal(res.headers.get('cache-control'), 'private, max-age=0, must-revalidate');
    const buf = new Uint8Array(await res.arrayBuffer());
    assert.equal(buf.length, 1024);

    const htmlRes = await fetch(`http://127.0.0.1:${port}/popup.html`);
    assert.equal(htmlRes.headers.get('cache-control'), 'no-store, no-cache, must-revalidate');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('Paused seek position survives loadeddata/canplay/seeked, delayed seekable ranges, and drifted currentTime until Play', async () => {
  const vm = await import('node:vm');
  let rawOffscreenSrc = fs.readFileSync(path.join(ROOT, 'js', 'offscreen-music.js'), 'utf8');
  rawOffscreenSrc = rawOffscreenSrc
    .replace(/import[\s\S]*?from '\.\/popup\/music\/tracks\.js';\n/, '')
    .replace(/import \{ KEYS, DEFAULTS \} from '\.\/core\/constants\.js';/, '')
    .replace(/import \{ clamp \} from '\.\/core\/dom\.js';/, '')
    .replace(/import \{ listCustomTracks, saveCustomTrack, deleteCustomTrack \} from '\.\/core\/media-store\.js';/, '');

  const { KEYS, DEFAULTS } = await import('../js/core/constants.js');
  const { AMBIENT_TRACKS, normalizeVolume, normalizeTrackIndex } = await import('../js/popup/music/tracks.js');
  const { clamp } = await import('../js/core/dom.js');

  let hostMessageListener = null;
  const hostPosted = [];
  const storageData = {
    [KEYS.ambientMusicEnabled]: false,
    [KEYS.ambientMusicTrack]: 0,
    [KEYS.ambientMusicPosition]: 83.2,
    [KEYS.ambientMusicDuration]: 210,
    [KEYS.ambientMusicDurationTrack]: AMBIENT_TRACKS[0].id,
  };
  let lastAudio = null;
  let seekableRange = [];

  class FakeRangeAudio {
    constructor() {
      this.paused = true;
      this.volume = 0.3;
      this.muted = false;
      this.currentTime = 0;
      this.duration = 210;
      this.readyState = 0;
      this.seeking = false;
      this.preload = 'metadata';
      this.src = '';
      this.seekable = {
        get length() { return seekableRange.length; },
        start: i => seekableRange[i][0],
        end: i => seekableRange[i][1],
      };
      this.listeners = new Map();
      lastAudio = this;
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, []);
      this.listeners.get(ev).push(fn);
    }
    emit(ev) {
      for (const fn of (this.listeners.get(ev) || []).slice()) fn();
    }
    load() {}
    play() {
      this.paused = false;
      this.emit('playing');
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
      this.emit('pause');
    }
  }

  const fakePort = {
    onMessage: { addListener: fn => { hostMessageListener = fn; } },
    onDisconnect: { addListener() {} },
    postMessage: m => hostPosted.push(m),
  };

  vm.runInNewContext(rawOffscreenSrc, {
    KEYS,
    DEFAULTS,
    AMBIENT_TRACKS,
    normalizeVolume,
    normalizeTrackIndex,
    clamp,
    listCustomTracks: async () => [],
    saveCustomTrack: async () => true,
    deleteCustomTrack: async () => true,
    Audio: FakeRangeAudio,
    navigator: {},
    chrome: {
      runtime: { connect: () => fakePort, onMessage: { addListener() {} }, getURL: p => p },
      storage: { local: { get: (_k, cb) => cb({ ...storageData }), set: obj => Object.assign(storageData, obj) } },
    },
    setTimeout,
    clearTimeout,
    URL,
    Blob,
    atob: s => Buffer.from(s, 'base64').toString('binary'),
  });

  await new Promise(r => setTimeout(r, 20));
  // Cached duration must already be populated on boot before audio metadata loads
  const initState = hostPosted.find(m => m.type === 'music-state');
  assert.equal(initState?.state?.currentTime, 83.2);
  assert.equal(initState?.state?.duration, 210);

  await hostMessageListener({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  // Only initial chunk [0, 1.2] seekable so far; Chromium clamps paused currentTime to 0.8s
  seekableRange = [[0, 1.2]];
  lastAudio.readyState = 3;
  lastAudio.currentTime = 0.8;
  lastAudio.emit('loadedmetadata');
  lastAudio.emit('loadeddata');
  lastAudio.emit('canplay');
  lastAudio.emit('seeked');
  lastAudio.emit('timeupdate');

  // Paused timestamp MUST NOT be overwritten by drifted currentTime (0.8s)
  await hostMessageListener({ type: 'music-cmd', cmd: 'client-count', clientCount: 0 });
  assert.equal(storageData[KEYS.ambientMusicPosition], 83.2);
  assert.equal(hostPosted.filter(m => m.type === 'music-progress').at(-1)?.currentTime, 83.2);

  // Even after full range becomes seekable and seeked fires while paused, pendingSeekTime stays locked so later Play resumes cleanly
  seekableRange = [[0, 210]];
  lastAudio.emit('progress');
  assert.equal(lastAudio.currentTime, 83.2);
  lastAudio.emit('seeked');
  lastAudio.currentTime = 0.8; // simulate Chromium idle suspension drift
  lastAudio.emit('timeupdate');
  assert.equal(lastAudio.currentTime, 83.2);

  await hostMessageListener({ type: 'music-cmd', cmd: 'client-hello', clientCount: 1 });
  await hostMessageListener({ type: 'music-cmd', cmd: 'set-enabled', enabled: true, persist: true });
  assert.equal(lastAudio.paused, false);
  assert.equal(lastAudio.currentTime, 83.2);
});

test('Extension music client init hydrates paused position and cached duration immediately and UI slider preserves paused time', async () => {
  const lsMap = new Map();
  const elements = new Map();
  const makeEl = id => {
    const el = {
      id,
      value: '0',
      max: '100',
      disabled: false,
      hidden: false,
      textContent: '',
      title: '',
      style: {},
      classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
      setAttribute() {},
      toggleAttribute() {},
      querySelector: () => null,
      addEventListener() {},
      removeEventListener() {},
    };
    elements.set(`#${id}`, el);
    return el;
  };

  makeEl('music-seek-slider');
  makeEl('music-time-cur');
  makeEl('music-time-dur');

  const { KEYS } = await import('../js/core/constants.js');
  const { AMBIENT_TRACKS } = await import('../js/popup/music/tracks.js');
  const chromeStore = {
    [KEYS.ambientMusicEnabled]: false,
    [KEYS.ambientMusicTrack]: 0,
    [KEYS.ambientMusicPosition]: 95,
    [KEYS.ambientMusicDuration]: 210,
    [KEYS.ambientMusicDurationTrack]: AMBIENT_TRACKS[0].id,
  };

  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    chrome: globalThis.chrome,
    location: globalThis.location,
  };

  const fakePort = {
    onMessage: { addListener() {} },
    onDisconnect: { addListener() {} },
    postMessage() {},
    disconnect() {},
  };

  globalThis.localStorage = {
    getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => { lsMap.set(k, String(v)); },
    removeItem: k => { lsMap.delete(k); },
  };
  globalThis.window = {
    location: new URL('chrome-extension://test-ext/popup.html?mode=floating'),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.location = globalThis.window.location;
  globalThis.document = {
    hidden: false,
    documentElement: { getAttribute: () => null, classList: { contains: () => false, toggle() {}, add() {}, remove() {} } },
    body: { classList: { contains: () => false, toggle() {}, add() {}, remove() {} } },
    querySelector: sel => elements.get(sel) || null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.chrome = {
    runtime: { id: 'test-ext', connect: () => fakePort, getURL: p => `chrome-extension://test-ext/${p}` },
    storage: {
      local: { get: (_k, cb) => cb({ ...chromeStore }), set: obj => Object.assign(chromeStore, obj), remove() {} },
      onChanged: { addListener() {}, removeListener() {} },
    },
  };

  try {
    const musicMod = await import(`../js/popup/music/index.js?extclient=${Date.now()}`);
    const uiMod = await import('../js/popup/music/ui.js');
    const tracksMod = await import('../js/popup/music/tracks.js');
    const ac = new AbortController();
    await musicMod.init(ac);

    assert.equal(tracksMod.musicState.currentTime, 95);
    assert.equal(tracksMod.musicState.duration, 210);
    assert.equal(elements.get('#music-seek-slider').value, '95');
    assert.equal(elements.get('#music-seek-slider').disabled, false);
    assert.equal(elements.get('#music-time-cur').textContent, '1:35');
    assert.equal(elements.get('#music-time-dur').textContent, '3:30');

    // Even before duration metadata arrives (duration=0), syncProgressUi must keep slider at 95 instead of snapping to 0
    tracksMod.musicState.duration = 0;
    uiMod.syncProgressUi();
    assert.equal(elements.get('#music-seek-slider').value, '95');
    assert.equal(elements.get('#music-time-cur').textContent, '1:35');
    ac.abort();
  } finally {
    globalThis.window = prevGlobals.window;
    globalThis.document = prevGlobals.document;
    globalThis.localStorage = prevGlobals.localStorage;
    globalThis.chrome = prevGlobals.chrome;
    globalThis.location = prevGlobals.location;
  }
});

test('desktop/forum-window.js static server serves audio MIME type and HTTP 206 Partial Content byte ranges', async () => {
  const { MIME_TYPES } = await import('../desktop/forum-utils.js');
  assert.equal(MIME_TYPES['.mp3'], 'audio/mpeg');
  const forumWindowSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'forum-window.js'), 'utf8');
  assert.ok(forumWindowSrc.includes("'Accept-Ranges': 'bytes'"));
  assert.ok(forumWindowSrc.includes('res.writeHead(206'));
  assert.ok(forumWindowSrc.includes("'Content-Range'"));
});

test('Seekable VLC-style media player supports scrubber fill, ±10s skip/seek actions, and Android MediaSession scrubbing', async () => {
  const playerSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'player.js'), 'utf8');
  assert.ok(playerSrc.includes('setPositionState'), 'Web MediaSession must publish position state for scrubbing');
  assert.ok(playerSrc.includes("bind('seekto'"), 'Web MediaSession must handle seekto');
  assert.ok(playerSrc.includes("bind('seekbackward'"), 'Web MediaSession must handle seekbackward');
  assert.ok(playerSrc.includes("bind('seekforward'"), 'Web MediaSession must handle seekforward');
  assert.ok(playerSrc.includes('export function skipMusicBy('), 'Player must expose skipMusicBy for ±10s controls');

  const offscreenSrc = fs.readFileSync(path.join(ROOT, 'js', 'offscreen-music.js'), 'utf8');
  assert.ok(offscreenSrc.includes('setPositionState') && offscreenSrc.includes("bind('seekto'"));

  const indexMod = await import('../js/popup/music/index.js');
  assert.equal(typeof indexMod.seekTrack, 'function');
  assert.equal(typeof indexMod.skipMusicBy, 'function');

  const indexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'index.js'), 'utf8');
  assert.ok(indexSrc.includes("startsWith('seek:')") && indexSrc.includes("'rewind'") && indexSrc.includes("'forward'"));

  const musicCss = fs.readFileSync(path.join(ROOT, 'css', 'ambient-music.css'), 'utf8');
  assert.ok(musicCss.includes('--music-seek-pct'));
  assert.ok(musicCss.includes('touch-action: none'));

  const javaService = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MusicPlaybackService.java'),
    'utf8'
  );
  assert.ok(javaService.includes('PlaybackState.ACTION_SEEK_TO'));
  assert.ok(javaService.includes('PlaybackState.ACTION_REWIND'));
  assert.ok(javaService.includes('PlaybackState.ACTION_FAST_FORWARD'));
  assert.ok(javaService.includes('public void onSeekTo(long pos)'));
  assert.ok(javaService.includes('ic_media_replay_10') && javaService.includes('ic_media_forward_10'));
  assert.ok(fs.existsSync(path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'res', 'drawable', 'ic_media_replay_10.xml')));
  assert.ok(fs.existsSync(path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'res', 'drawable', 'ic_media_forward_10.xml')));
});

test('MV3 offscreen document without chrome.storage persists track and timestamp across sessions via background.js RPC', async () => {
  const vm = await import('node:vm');
  const bgSrc = fs.readFileSync(path.join(ROOT, 'js', 'background.js'), 'utf8');
  let rawOffscreenSrc = fs.readFileSync(path.join(ROOT, 'js', 'offscreen-music.js'), 'utf8');
  rawOffscreenSrc = rawOffscreenSrc
    .replace(/import[\s\S]*?from '\.\/popup\/music\/tracks\.js';\n/, '')
    .replace(/import \{ KEYS, DEFAULTS \} from '\.\/core\/constants\.js';/, '')
    .replace(/import \{ clamp \} from '\.\/core\/dom\.js';/, '')
    .replace(/import \{ listCustomTracks, saveCustomTrack, deleteCustomTrack \} from '\.\/core\/media-store\.js';/, '');

  const { KEYS, DEFAULTS } = await import('../js/core/constants.js');
  const { AMBIENT_TRACKS, normalizeVolume, normalizeTrackIndex } = await import('../js/popup/music/tracks.js');
  const { clamp } = await import('../js/core/dom.js');

  const swStorageData = {};

  const startExtensionSession = async () => {
    const connectListeners = [];
    const bgMsgListeners = [];
    let hostPair = null;
    let lastAudio = null;
    const clientPosted = [];
    const offscreenWinListeners = new Map();

    const makePortPair = name => {
      const serverMsg = [];
      const serverDisc = [];
      const clientMsg = [];
      const serverPort = {
        name,
        onMessage: { addListener: fn => serverMsg.push(fn) },
        onDisconnect: { addListener: fn => serverDisc.push(fn) },
        postMessage: msg => clientMsg.forEach(fn => fn(msg)),
      };
      const clientPort = {
        name,
        onMessage: { addListener: fn => clientMsg.push(fn) },
        onDisconnect: { addListener() {} },
        postMessage: msg => serverMsg.forEach(fn => fn(msg)),
        disconnect: () => serverDisc.forEach(fn => fn()),
      };
      return { serverPort, clientPort };
    };

    class FakeMv3Audio {
      constructor() {
        this.paused = true;
        this.volume = 0.3;
        this.muted = false;
        this.currentTime = 0;
        this.duration = 210;
        this.readyState = 3;
        this.seeking = false;
        this.preload = 'metadata';
        this.src = '';
        this.listeners = new Map();
        lastAudio = this;
      }
      addEventListener(ev, fn) {
        if (!this.listeners.has(ev)) this.listeners.set(ev, []);
        this.listeners.get(ev).push(fn);
      }
      emit(ev) {
        for (const fn of (this.listeners.get(ev) || []).slice()) fn();
      }
      load() {}
      play() {
        this.paused = false;
        this.emit('playing');
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
        this.emit('pause');
      }
    }

    const fakeBgChrome = {
      runtime: {
        onInstalled: { addListener() {} },
        onStartup: { addListener() {} },
        onConnect: { addListener: fn => connectListeners.push(fn) },
        onMessage: { addListener: fn => bgMsgListeners.push(fn) },
        getContexts: async () => (hostPair ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []),
        getURL: p => `chrome-extension://test/${p}`,
      },
      storage: {
        local: {
          get: (keys, cb) => {
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            for (const k of list) {
              if (Object.prototype.hasOwnProperty.call(swStorageData, k)) out[k] = swStorageData[k];
            }
            cb(out);
          },
          set: (obj, cb) => {
            Object.assign(swStorageData, obj);
            if (typeof cb === 'function') cb();
          },
        },
      },
      offscreen: {
        createDocument: async () => {
          hostPair = makePortPair('mathglass-music-host');
          // Intentionally NO chrome.storage in offscreen sandbox (matches Chrome MV3!)
          vm.runInNewContext(rawOffscreenSrc, {
            KEYS,
            DEFAULTS,
            AMBIENT_TRACKS,
            normalizeVolume,
            normalizeTrackIndex,
            clamp,
            listCustomTracks: async () => [],
            saveCustomTrack: async () => true,
            deleteCustomTrack: async () => true,
            Audio: FakeMv3Audio,
            navigator: {},
            window: {
              addEventListener: (ev, fn) => {
                if (!offscreenWinListeners.has(ev)) offscreenWinListeners.set(ev, []);
                offscreenWinListeners.get(ev).push(fn);
              },
            },
            chrome: {
              runtime: {
                connect: () => {
                  queueMicrotask(() => connectListeners.forEach(fn => fn(hostPair.serverPort)));
                  return hostPair.clientPort;
                },
                onMessage: { addListener() {} },
                sendMessage: (msg, cb) => {
                  let replied = false;
                  const reply = r => {
                    if (replied) return;
                    replied = true;
                    if (typeof cb === 'function') cb(r);
                  };
                  for (const fn of bgMsgListeners) {
                    fn(msg, {}, reply);
                  }
                },
                getURL: p => `chrome-extension://test/${p}`,
              },
            },
            setTimeout,
            clearTimeout,
            URL,
            Blob,
            atob: s => Buffer.from(s, 'base64').toString('binary'),
          });
        },
        closeDocument: async () => { hostPair = null; },
      },
      sidePanel: { setPanelBehavior: async () => {}, setOptions: async () => {} },
      action: { onClicked: { addListener() {} } },
      tabs: { query: async () => [] },
      windows: { onRemoved: { addListener() {} } },
    };

    vm.runInNewContext(bgSrc, { chrome: fakeBgChrome, setTimeout, clearTimeout, URL, console });

    const clientPair = makePortPair('mathglass-music-client');
    clientPair.clientPort.onMessage.addListener(m => clientPosted.push(m));
    connectListeners.forEach(fn => fn(clientPair.serverPort));
    await new Promise(r => setTimeout(r, 40));

    return {
      sendCmd: (cmd, extra = {}) => clientPair.clientPort.postMessage({ type: 'music-cmd', cmd, ...extra }),
      clientPosted,
      getAudio: () => lastAudio,
      triggerPagehide: () => {
        for (const fn of (offscreenWinListeners.get('pagehide') || [])) fn();
      },
      disconnectClient: () => clientPair.clientPort.disconnect(),
    };
  };

  // Session 1: choose Track 2 (Space Ambient), play to 118.75s, then pause
  const s1 = await startExtensionSession();
  s1.sendCmd('select', { index: 2, autoplay: true, persist: true });
  await new Promise(r => setTimeout(r, 20));
  s1.getAudio().currentTime = 118.75;
  s1.getAudio().emit('timeupdate');
  await new Promise(r => setTimeout(r, 20));
  s1.sendCmd('set-enabled', { enabled: false, persist: true });
  await new Promise(r => setTimeout(r, 20));
  s1.triggerPagehide();
  await new Promise(r => setTimeout(r, 20));

  assert.equal(swStorageData[KEYS.ambientMusicTrack], 2);
  assert.equal(swStorageData[KEYS.ambientMusicPosition], 118.75);
  assert.equal(swStorageData[KEYS.ambientMusicEnabled], false);

  // Session 2 (brand new SW + offscreen instance after browser restart): restores paused Track 2 @ 118.75s
  const s2 = await startExtensionSession();
  const s2State = s2.clientPosted.filter(m => m.type === 'music-state').at(-1);
  assert.equal(s2State?.state?.trackIndex, 2);
  assert.equal(s2State?.state?.activeTrackId, AMBIENT_TRACKS[2].id);
  assert.equal(s2State?.state?.currentTime, 118.75);
  assert.equal(s2.getAudio().paused, true);
  s2.getAudio().emit('loadedmetadata');
  assert.equal(s2.getAudio().currentTime, 118.75);

  // Switch to Track 1, play to 64.25s, and close without pausing -> Session 3 auto-resumes Track 1 @ 64.25s
  s2.sendCmd('select', { index: 1, autoplay: true, persist: true });
  await new Promise(r => setTimeout(r, 20));
  s2.getAudio().currentTime = 64.25;
  s2.getAudio().emit('timeupdate');
  await new Promise(r => setTimeout(r, 20));
  s2.triggerPagehide();
  await new Promise(r => setTimeout(r, 20));

  const s3 = await startExtensionSession();
  const s3State = s3.clientPosted.filter(m => m.type === 'music-state').at(-1);
  assert.equal(s3State?.state?.trackIndex, 1);
  assert.equal(s3State?.state?.activeTrackId, AMBIENT_TRACKS[1].id);
  assert.equal(s3.getAudio().paused, false);
  assert.equal(s3.getAudio().currentTime, 64.25);
});

test('Bookmarklet inline and floating panels synchronize ambient music without overlapping audio and hand off cleanly on close', async () => {
  const vm = await import('node:vm');
  const esbuild = await import('esbuild');
  const built = esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'js', 'popup', 'music', 'index.js')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'MathGlassMusicBundle',
    platform: 'browser',
  });
  const bundleCode = built.outputFiles[0].text;
  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'bridge.js'), 'utf8');
  assert.ok(bridgeSrc.includes("case 'music-handoff':"));
  assert.ok(bridgeSrc.includes('window.__handoffAmbientMusic?.()'));

  const sharedLs = new Map();
  const channelPeers = new Map();
  const frameRegistry = new Map();

  function createPeerPanel(mode) {
    const winListeners = new Map();
    const docListeners = new Map();
    const createdAudios = [];
    const elements = new Map();
    const makeEl = id => {
      const el = {
        id,
        value: '0',
        max: '100',
        disabled: false,
        hidden: false,
        textContent: '',
        title: '',
        innerHTML: '',
        style: { setProperty() {}, removeProperty() {} },
        classList: {
          _set: new Set(),
          add(...cls) { cls.forEach(c => this._set.add(c)); },
          remove(...cls) { cls.forEach(c => this._set.delete(c)); },
          toggle(c, force) {
            const on = force === undefined ? !this._set.has(c) : Boolean(force);
            if (on) this._set.add(c); else this._set.delete(c);
            return on;
          },
          contains(c) { return this._set.has(c); },
        },
        setAttribute() {},
        removeAttribute() {},
        toggleAttribute() {},
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        removeEventListener() {},
      };
      elements.set(`#${id}`, el);
      return el;
    };
    for (const id of [
      'music-toggle', 'music-popup', 'music-play-btn', 'music-prev-btn', 'music-next-btn',
      'music-shuffle-btn', 'music-loop-one-btn', 'music-mute-btn', 'music-vol-slider',
      'music-vol-val', 'music-seek-slider', 'music-time-cur', 'music-time-dur',
      'music-rewind-btn', 'music-forward-btn', 'music-track-list', 'music-add-btn',
      'music-custom-only-btn', 'music-file-input', 'music-track-title', 'music-track-artist',
      'music-import-status',
    ]) makeEl(id);

    class FakePeerAudio {
      constructor() {
        this.paused = true;
        this.volume = 0.3;
        this.muted = false;
        this.currentTime = 0;
        this.duration = 210;
        this.readyState = 3;
        this.seeking = false;
        this.preload = 'metadata';
        this.src = '';
        this.listeners = new Map();
        createdAudios.push(this);
      }
      addEventListener(ev, fn) {
        if (!this.listeners.has(ev)) this.listeners.set(ev, []);
        this.listeners.get(ev).push(fn);
      }
      removeEventListener(ev, fn) {
        const list = this.listeners.get(ev);
        if (list) this.listeners.set(ev, list.filter(f => f !== fn));
      }
      emit(ev) {
        for (const fn of (this.listeners.get(ev) || []).slice()) fn();
      }
      load() {}
      play() {
        this.paused = false;
        this.emit('playing');
        return Promise.resolve();
      }
      pause() {
        if (this.paused) return;
        this.paused = true;
        this.emit('pause');
      }
    }

    class FakeBroadcastChannel {
      constructor(name) {
        this.name = name;
        this.listeners = new Set();
        if (!channelPeers.has(name)) channelPeers.set(name, new Set());
        channelPeers.get(name).add(this);
      }
      addEventListener(ev, fn) {
        if (ev === 'message') this.listeners.add(fn);
      }
      removeEventListener(ev, fn) {
        if (ev === 'message') this.listeners.delete(fn);
      }
      postMessage(data) {
        const peers = channelPeers.get(this.name) || new Set();
        for (const peer of peers) {
          if (peer === this) continue;
          queueMicrotask(() => {
            for (const fn of peer.listeners) fn({ data });
          });
        }
      }
      close() {
        channelPeers.get(this.name)?.delete(this);
        this.listeners.clear();
      }
    }

    const parentProxy = {
      postMessage(msg) {
        for (const [otherMode, otherFrame] of frameRegistry.entries()) {
          if (otherMode === mode) continue;
          if (msg?.type === 'latex-music-sync') {
            queueMicrotask(() => otherFrame.dispatchWin('message', { source: otherFrame.parentProxy, origin: 'https://www.mathematica.gr', data: msg }));
          }
        }
      },
    };

    const win = {
      location: new URL(`http://127.0.0.1:3000/popup.html?mode=${mode}`),
      parent: parentProxy,
      BroadcastChannel: FakeBroadcastChannel,
      localStorage: {
        getItem: k => (sharedLs.has(k) ? sharedLs.get(k) : null),
        setItem: (k, v) => { sharedLs.set(k, String(v)); },
        removeItem: k => { sharedLs.delete(k); },
      },
      addEventListener(ev, fn) {
        if (!winListeners.has(ev)) winListeners.set(ev, []);
        winListeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        const list = winListeners.get(ev);
        if (list) winListeners.set(ev, list.filter(f => f !== fn));
      },
      requestAnimationFrame: cb => setTimeout(() => cb(Date.now()), 0),
      cancelAnimationFrame: id => clearTimeout(id),
      setTimeout,
      clearTimeout,
      URL,
      AbortController,
      Date,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Map,
      Set,
      Promise,
      JSON,
      CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
      Audio: FakePeerAudio,
      indexedDB: undefined,
      fetch: undefined,
    };
    win.window = win;
    win.self = win;

    const doc = {
      hidden: false,
      documentElement: {
        getAttribute: k => {
          if (k === 'data-inline' && mode === 'inline') return 'true';
          if (k === 'data-floating-panel' && mode === 'floating') return 'true';
          return null;
        },
        classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
      },
      body: { classList: { contains: () => false, toggle() {}, add() {}, remove() {} } },
      querySelector: sel => elements.get(sel) || null,
      querySelectorAll: () => [],
      addEventListener(ev, fn) {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        const list = docListeners.get(ev);
        if (list) docListeners.set(ev, list.filter(f => f !== fn));
      },
    };
    win.document = doc;

    const dispatchWin = (ev, eventObj = {}) => {
      for (const fn of (winListeners.get(ev) || []).slice()) fn({ type: ev, ...eventObj });
    };
    frameRegistry.set(mode, { win, parentProxy, dispatchWin });

    const ctx = vm.createContext(win);
    vm.runInContext(bundleCode, ctx);
    const ac = new AbortController();
    return {
      api: win.MathGlassMusicBundle,
      win,
      elements,
      ac,
      init: () => win.MathGlassMusicBundle.init(ac),
      getAudios: () => createdAudios,
      getActiveAudio: () => createdAudios.at(-1) || null,
      dispatchWin,
    };
  }

  // 1. Inline panel boots and starts playing Track 0 up to 42.5s
  const inlinePanel = createPeerPanel('inline');
  await inlinePanel.init();
  inlinePanel.api.setMusicEnabled(true, true);
  await new Promise(r => setTimeout(r, 25));
  const inlineAudio = inlinePanel.getActiveAudio();
  assert.ok(inlineAudio && inlineAudio.paused === false, 'Inline panel must actively play');
  inlineAudio.currentTime = 42.5;
  inlineAudio.emit('timeupdate');
  await new Promise(r => setTimeout(r, 25));

  // 2. Floating panel opens while inline is playing -> mirrors state/time and MUST NOT spawn playing audio
  const floatingPanel = createPeerPanel('floating');
  await floatingPanel.init();
  await new Promise(r => setTimeout(r, 30));

  const floatingAudio = floatingPanel.getActiveAudio();
  assert.ok(!floatingAudio || floatingAudio.paused === true, 'Floating panel must NEVER play overlapping audio when inline owns playback');
  assert.equal(floatingPanel.elements.get('#music-play-btn').classList.contains('is-playing'), true);
  assert.equal(floatingPanel.elements.get('#music-seek-slider').value, '43');
  assert.equal(floatingPanel.elements.get('#music-time-cur').textContent, '0:42');

  // 3. Controls in floating panel (volume, shuffle, loop-one, seek, pause) update inline owner in real time
  floatingPanel.api.setMusicVolume(0.65, true);
  floatingPanel.api.toggleMusicShuffle();
  floatingPanel.api.toggleMusicLoopOne();
  floatingPanel.api.seekTrack(90);
  await new Promise(r => setTimeout(r, 30));

  assert.equal(inlineAudio.volume, 0.65);
  assert.equal(inlineAudio.currentTime, 90);
  assert.equal(inlinePanel.elements.get('#music-shuffle-btn').classList.contains('active'), true);
  assert.equal(inlinePanel.elements.get('#music-loop-one-btn').classList.contains('active'), true);

  // Pause from floating -> inline pauses; both stay synced
  floatingPanel.api.toggleMusicPlayPause();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(inlineAudio.paused, true);
  assert.equal(inlinePanel.elements.get('#music-play-btn').classList.contains('is-playing'), false);
  assert.equal(floatingPanel.elements.get('#music-play-btn').classList.contains('is-playing'), false);

  // 4. Press Play in floating -> floating becomes owner & plays; inline stays paused and receives progress
  floatingPanel.api.toggleMusicPlayPause();
  await new Promise(r => setTimeout(r, 30));
  const floatingAudioAfterPlay = floatingPanel.getActiveAudio();
  assert.ok(floatingAudioAfterPlay && floatingAudioAfterPlay.paused === false, 'Floating panel must start playback on Play click');
  assert.equal(inlineAudio.paused, true, 'Inline audio must remain paused while floating owns playback');
  assert.equal(inlinePanel.elements.get('#music-play-btn').classList.contains('is-playing'), true);

  floatingAudioAfterPlay.currentTime = 105.2;
  await new Promise(r => setTimeout(r, 260));
  floatingAudioAfterPlay.emit('timeupdate');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(inlinePanel.elements.get('#music-seek-slider').value, '105');

  // 5. Closing floating panel hands off playback ownership cleanly to surviving inline panel
  floatingPanel.win.__handoffAmbientMusic();
  floatingPanel.ac.abort();
  await new Promise(r => setTimeout(r, 35));

  assert.equal(floatingAudioAfterPlay.paused, true, 'Closed floating panel must pause its own audio');
  assert.equal(inlineAudio.paused, false, 'Surviving inline panel must seamlessly take over playback on handoff');
  assert.equal(inlineAudio.currentTime, 105.2, 'Handoff must resume at the exact current track timestamp');

  inlinePanel.ac.abort();
});







