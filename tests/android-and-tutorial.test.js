import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Android music notification service, manifest permissions, and JS bridge are properly configured', () => {
  const manifestXml = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifestXml.includes('android.permission.POST_NOTIFICATIONS'));
  assert.ok(manifestXml.includes('android.permission.FOREGROUND_SERVICE'));
  assert.ok(manifestXml.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'));
  assert.ok(manifestXml.includes('android:name=".MusicPlaybackService"'));
  assert.ok(manifestXml.includes('android:foregroundServiceType="mediaPlayback"'));
  assert.ok(manifestXml.includes('android:exported="false"'));

  const serviceJava = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MusicPlaybackService.java'),
    'utf8'
  );
  for (const token of [
    'Notification.MediaStyle',
    'MediaSession',
    'ACTION_PREV',
    'ACTION_PLAY',
    'ACTION_PAUSE',
    'ACTION_NEXT',
    'ACTION_STOP',
    'FLAG_IMMUTABLE',
    'setDeleteIntent',
    'setContentIntent',
    'dispatchMusicActionFromNotification',
  ]) {
    assert.ok(serviceJava.includes(token), `MusicPlaybackService.java must contain ${token}`);
  }

  const mainActivityJava = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );
  for (const token of [
    'Manifest.permission.POST_NOTIFICATIONS',
    'public void updateMusicNotification(',
    'public void clearMusicNotification()',
    'window.__onMathGlassAndroidMusicAction',
    'stopService(new Intent(this, MusicPlaybackService.class))',
  ]) {
    assert.ok(mainActivityJava.includes(token), `MainActivity.java must contain ${token}`);
  }

  const playerJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'player.js'), 'utf8');
  assert.ok(playerJs.includes('syncAndroidMusicNotification'));
  assert.ok(playerJs.includes('window.MathGlassAndroid.updateMusicNotification'));
});

test('Android tutorial slides 9, 10, 13, 14 focus accurately without card overlapping spotlight', async () => {
  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');
  const mobileSteps = getAllStepDefinitions({ isMobile: true, isDesktop: false, isExtension: false, isInline: false });
  assert.equal(mobileSteps[8]?.id, 'settings-engines', 'Slide 9 on mobile must be settings-engines');
  assert.equal(mobileSteps[9]?.id, 'settings-transfer', 'Slide 10 on mobile must be settings-transfer');
  assert.equal(mobileSteps[12]?.id, 'wallpaper-background', 'Slide 13 on mobile must be wallpaper-background');
  assert.equal(mobileSteps[13]?.id, 'ambient-music', 'Slide 14 on mobile must be ambient-music');

  const tutorialIndexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'tutorial', 'index.js'), 'utf8');
  assert.ok(tutorialIndexSrc.includes('scrollHeaderToggleIntoView'));
  assert.ok(tutorialIndexSrc.includes('constrainPopupForTutorial'));
  assert.ok(tutorialIndexSrc.includes('scrollPopupToStepTargets'));

  // Test positionCardAndSpotlight directly against compact mobile dimensions (360x760)
  const makeEl = rect => ({
    style: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    closest: () => null,
    getBoundingClientRect: () => ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }),
  });

  const savedWindow = globalThis.window;
  const savedDocument = globalThis.document;
  const savedGetComputedStyle = globalThis.getComputedStyle;
  try {
    const popupTarget = makeEl({ left: 10, top: 48, right: 350, bottom: 418 }); // constrained 370px popup on 760px screen
    const tallCardRect = { left: 0, top: 0, right: 336, bottom: 250 };
    const tightTallCardRect = { left: 0, top: 0, right: 336, bottom: 400 };
    let activeCardRect = tallCardRect;

    const cardEl = {
      style: {},
      getBoundingClientRect: () => ({
        ...activeCardRect,
        width: activeCardRect.right - activeCardRect.left,
        height: activeCardRect.bottom - activeCardRect.top,
      }),
    };
    const els = {
      overlayEl: makeEl({ left: 0, top: 0, right: 360, bottom: 760 }),
      backdropEl: makeEl({ left: 0, top: 0, right: 360, bottom: 760 }),
      spotlightEl: makeEl({ left: 0, top: 0, right: 0, bottom: 0 }),
      cardEl,
    };

    globalThis.window = { innerWidth: 360, innerHeight: 760 };
    globalThis.document = {
      documentElement: { clientWidth: 360, clientHeight: 760 },
      querySelector: sel => (sel === '#wallpaper-popup' ? popupTarget : null),
    };
    globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });

    const { positionCardAndSpotlight } = await import('../js/popup/tutorial/overlay.js');

    // Case 1: Normal constrained popup (slide 13/14): card fits cleanly below spotlight without overlap
    activeCardRect = tallCardRect;
    positionCardAndSpotlight(els, { targets: ['#wallpaper-popup'] });
    const cardTop1 = parseFloat(cardEl.style.top);
    const spotBottom1 = parseFloat(els.spotlightEl.style.top) + parseFloat(els.spotlightEl.style.height);
    assert.ok(cardTop1 >= spotBottom1, `Expected cardTop (${cardTop1}) >= spotBottom (${spotBottom1})`);

    // Case 2: Tight vertical band where natural card height > remaining space below spotlight:
    // card must still stay below spotlight with constrained maxHeight rather than covering popup!
    activeCardRect = tightTallCardRect;
    positionCardAndSpotlight(els, { targets: ['#wallpaper-popup'] });
    const cardTop2 = parseFloat(cardEl.style.top);
    assert.ok(cardTop2 >= spotBottom1, `Expected card to sit below spotlight even on tight screens (cardTop=${cardTop2}, spotBottom=${spotBottom1})`);
    assert.ok(parseFloat(cardEl.style.maxHeight) >= 120, 'Expected constrained card maxHeight when band is tight');
  } finally {
    globalThis.window = savedWindow;
    globalThis.document = savedDocument;
    globalThis.getComputedStyle = savedGetComputedStyle;
  }
});

test('Android Web-mode BusyTeX runtime bridge, 404 fallback, MIME types, and WebView iframe guards are in place', () => {
  const mainActivityJava = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );

  // Runtime bridge must run on all override-enabled forum pages BEFORE overrideJs
  const bridgeCheckIdx = mainActivityJava.indexOf('if (overrideEnabled || isReply)');
  const bridgeEvalIdx = mainActivityJava.indexOf('view.evaluateJavascript(buildInlineRuntimeBridgeJs(), null);');
  const overrideEvalIdx = mainActivityJava.indexOf('if (!overrideJs.isEmpty())');
  assert.ok(bridgeCheckIdx !== -1 && bridgeEvalIdx !== -1 && overrideEvalIdx !== -1);
  assert.ok(bridgeCheckIdx < bridgeEvalIdx && bridgeEvalIdx < overrideEvalIdx, 'buildInlineRuntimeBridgeJs must run before overrideJs on forum pages');

  // MIME types & synthetic 404 response with CORS header for missing local chunks (allows remote GitHub fallback)
  assert.ok(mainActivityJava.includes('lower.endsWith(".wasm")'));
  assert.ok(mainActivityJava.includes('"application/wasm"'));
  assert.ok(mainActivityJava.includes('lower.endsWith(".data")'));
  assert.ok(mainActivityJava.includes('404,\n                "Not Found"'));

  const texlyreJs = fs.readFileSync(path.join(ROOT, 'lib', 'busytex', 'texlyre-busytex.js'), 'utf8');
  assert.ok(/async function ensureCacheVersion\(\) \{\s*try \{/.test(texlyreJs));
  assert.ok(/try \{\s*return await navigator\.locks\.request/.test(texlyreJs));

  const overrideJs = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  assert.ok(overrideJs.includes('if (!runnerLoadFailed) return runnerFrame;'));

  assert.ok(fs.existsSync(path.join(ROOT, 'busytex-runner.html')));
});
