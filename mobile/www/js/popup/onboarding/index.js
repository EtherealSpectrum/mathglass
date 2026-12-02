import { KEYS } from '../../core/constants.js';
import { get, set, mirrorGet } from '../../core/storage.js';
import { state } from '../settings.js';
import { openFontPicker, initFontPicker } from './font-picker.js';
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

/**
 * Orchestrates the MathGlass v3.7.0 first-run onboarding sequence:
 * 1. Toolbar Dataset Chooser -> 2. Font Picker -> 3. Interactive Tutorial -> Editor.
 *
 * @param {AbortController} ac
 * @param {() => void} [onComplete]
 * @returns {Promise<void>}
 */
export async function init(ac, onComplete) {
  await initFontPicker(ac, null, { autoOpen: false });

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
    state.firstRun = false;
    set(KEYS.firstRun, false);
    try { localStorage.setItem('latex_dataset_chosen', 'true'); } catch { }
    try { localStorage.setItem('latex_tutorial_seen', 'true'); } catch { }
    onComplete?.();
  };

  const showDatasetStep = () => {
    if (ac.signal.aborted) return;
    openDatasetChooser(true, {
      onComplete: showFontStep,
      onSkip: finishOnboarding,
    });
  };

  const showFontStep = () => {
    if (ac.signal.aborted) return;
    openFontPicker({
      force: true,
      onComplete: startTutorialStep,
      onBack: showDatasetStep,
      onSkip: finishOnboarding,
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
        onClose: finishOnboarding,
      });
    }, 80);
  };

  showDatasetStep();
}
