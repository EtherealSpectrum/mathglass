import { KEYS } from '../../core/constants.js';
import { get, set, mirrorGet } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { startOnboardingMusic, completeOnboardingMusic } from '../music/index.js';
import { openFontPicker, initFontPicker } from './font-picker.js';
import { openEnginePicker, initEnginePicker } from './engine-picker.js';
import { openDatasetChooser } from '../tutorial/dataset-chooser.js';
import { openTutorial } from '../tutorial/index.js';

export {
  ONBOARDING_FONT_OPTIONS,
  ONBOARDING_MONO_FONT_OPTIONS,
  isFontPickerOpen,
  openFontPicker,
  closeFontPicker,
  handleFontPickerKey,
  initFontPicker,
} from './font-picker.js';

export {
  ONBOARDING_ENGINE_OPTIONS,
  isEnginePickerOpen,
  openEnginePicker,
  closeEnginePicker,
  handleEnginePickerKey,
  initEnginePicker,
} from './engine-picker.js';

/**
 * Orchestrates the MathGlass v3.8.4 first-run onboarding sequence:
 * 1. Toolbar Dataset Chooser -> 2. Math Engine Picker -> 3. Font Picker -> 4. Interactive Tutorial -> Editor.
 *
 * @param {AbortController} ac
 * @param {() => void} [onComplete]
 * @returns {Promise<void>}
 */
export async function init(ac, onComplete) {
  await initEnginePicker(ac);
  await initFontPicker(ac, null, { autoOpen: false });

  const isInline = document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
  if (isInline) {
    onComplete?.();
    return;
  }

  const stored = await get([KEYS.firstRun]);
  const rawFirst = stored[KEYS.firstRun] ?? mirrorGet(KEYS.firstRun, 'bool');
  const isFirst = rawFirst === undefined ? true : rawFirst !== false;
  state.firstRun = isFirst;

  if (!isFirst || ac.signal.aborted) {
    onComplete?.();
    return;
  }

  const finishOnboarding = () => {
    if (ac.signal.aborted) return;
    completeOnboardingMusic();
    state.firstRun = false;
    set(KEYS.firstRun, false);
    try { localStorage.setItem('latex_dataset_chosen', 'true'); } catch { }
    try { localStorage.setItem('latex_tutorial_seen', 'true'); } catch { }
    onComplete?.();
  };

  const skipOnboarding = () => finishOnboarding();

  const showDatasetStep = () => {
    if (ac.signal.aborted) return;
    openDatasetChooser(true, {
      onComplete: showEngineStep,
      onSkip: skipOnboarding,
    });
  };

  const showEngineStep = () => {
    if (ac.signal.aborted) return;
    openEnginePicker({
      force: true,
      onComplete: showFontStep,
      onBack: showDatasetStep,
      onSkip: skipOnboarding,
    });
  };

  const showFontStep = () => {
    if (ac.signal.aborted) return;
    openFontPicker({
      force: true,
      onComplete: startTutorialStep,
      onBack: showEngineStep,
      onSkip: skipOnboarding,
    });
  };

  const startTutorialStep = () => {
    if (ac.signal.aborted) return;
    state.firstRun = false;
    set(KEYS.firstRun, false);
    setTimeout(() => {
      if (ac.signal.aborted) return;
      openTutorial(true, {
        isOnboardingStep: true,
        onBack: showFontStep,
        onClose: isSkipped => finishOnboarding(Boolean(isSkipped)),
      });
    }, 80);
  };

  void startOnboardingMusic();
  showDatasetStep();
}
