import { build as buildGrid, registerToolbarHooks } from './builder.js';
import {
  clearSearchIndexCache,
  renderSymbolSearchResults,
  openSymbolSearch,
  closeSymbolSearch,
  toggleSymbolSearch,
} from './search.js';
import {
  setPanelAnchors,
  openRecent,
  refreshRecentIfOpen,
  closeAllPopups,
  toggleSettingsFromPanel,
  toggleRecentFromPanel,
  bind,
} from './popups.js';

registerToolbarHooks({
  onCloseAll: closeAllPopups,
  onRefreshRecent: refreshRecentIfOpen,
  onToggleSearch: toggleSymbolSearch,
});

/**
 * Rebuilds the symbol toolbars and clears the symbol search cache.
 * @returns {void}
 */
export function build() {
  buildGrid(clearSearchIndexCache);
}

export {
  setPanelAnchors,
  openRecent,
  closeAllPopups,
  toggleSettingsFromPanel,
  toggleRecentFromPanel,
  renderSymbolSearchResults,
  openSymbolSearch,
  closeSymbolSearch,
  toggleSymbolSearch,
  bind,
};
