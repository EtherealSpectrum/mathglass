import { KEYS, LIMITS } from '../../core/constants.js';
import { state, persist } from './state.js';

/**
 * Records a rendered equation in recent equation history.
 * @param {string} latex
 * @returns {void}
 */
export function recordEquationHistory(latex) {
  const clean = typeof latex === 'string' ? latex.trim() : '';
  if (!clean) return;
  state.equationHistory = [clean, ...state.equationHistory.filter(item => item !== clean)].slice(0, LIMITS.equationHistoryMax);
  persist(KEYS.equationHistory, state.equationHistory);
}

/**
 * Toggles favorite star status for an equation string.
 * @param {string} latex
 * @returns {boolean} New favorite status.
 */
export function toggleFavoriteEquation(latex) {
  const clean = typeof latex === 'string' ? latex.trim() : '';
  if (!clean) return false;
  const exists = state.favoriteEquations.includes(clean);
  if (exists) {
    state.favoriteEquations = state.favoriteEquations.filter(item => item !== clean);
  } else {
    state.favoriteEquations = [clean, ...state.favoriteEquations].slice(0, 24);
  }
  persist(KEYS.favoriteEquations, state.favoriteEquations);
  return !exists;
}

/**
 * Removes an equation from history and favorites.
 * @param {string} latex
 * @returns {void}
 */
export function removeEquationFromHistory(latex) {
  const clean = typeof latex === 'string' ? latex.trim() : '';
  if (!clean) return;
  if (state.equationHistory.includes(clean)) {
    state.equationHistory = state.equationHistory.filter(item => item !== clean);
    persist(KEYS.equationHistory, state.equationHistory);
  }
  if (state.favoriteEquations.includes(clean)) {
    state.favoriteEquations = state.favoriteEquations.filter(item => item !== clean);
    persist(KEYS.favoriteEquations, state.favoriteEquations);
  }
}

/**
 * Clears all equation history items.
 * @returns {void}
 */
export function clearEquationHistory() {
  state.equationHistory = [];
  persist(KEYS.equationHistory, []);
}
