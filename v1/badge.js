/**
 * badge.js
 * -----------------------------------------------------------------------
 * Manages the chrome.action badge (the small colored text on the toolbar
 * icon). Called from background.js only — the badge is a global/tab-
 * agnostic piece of UI, so we centralize all writes here to avoid races.
 * -----------------------------------------------------------------------
 */

const SACBadge = (() => {
  const COLORS = {
    working: '#2563eb', // blue — currently working
    done: '#16a34a', // green — target complete
    warning: '#f59e0b', // amber — not logged in / error
    idle: '#6b7280' // gray — not marked / no data
  };

  /** Set badge text + color. Empty string clears the badge. */
  async function setBadge(text, colorKey = 'working') {
    try {
      await chrome.action.setBadgeText({ text: text || '' });
      await chrome.action.setBadgeBackgroundColor({ color: COLORS[colorKey] || COLORS.idle });
      if (chrome.action.setBadgeTextColor) {
        await chrome.action.setBadgeTextColor({ color: '#ffffff' });
      }
    } catch (err) {
      // Badge failures should never crash the extension.
      console.warn('[SACBadge] failed to set badge:', err);
    }
  }

  /** Clear the badge entirely. */
  async function clearBadge() {
    await setBadge('', 'idle');
  }

  /**
   * Update the badge from a computed attendance view model (see timer.js
   * buildViewModel). Respects the user's badgeEnabled setting.
   */
  async function updateFromViewModel(vm, settings) {
    if (!settings?.badgeEnabled) {
      await clearBadge();
      return;
    }
    if (!vm) {
      await setBadge('?', 'warning');
      return;
    }
    if (vm.targetReached) {
      await setBadge('DONE', 'done');
      return;
    }
    if (!vm.currentlyIn) {
      await clearBadge();
      return;
    }
    // Compact remaining-time label, e.g. "45m" or "1h12m" (no space, fits badge).
    const totalMin = Math.round(vm.remainingMinutes);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    const label = h > 0 ? `${h}ʰ${m}ᵐ` : `${m}ᵐ`;
    await setBadge(label, 'working');
  }

  async function showLoginRequired() {
    await setBadge('!', 'warning');
  }

  async function showError() {
    await setBadge('x', 'warning');
  }

  return { setBadge, clearBadge, updateFromViewModel, showLoginRequired, showError, COLORS };
})();

if (typeof self !== 'undefined') {
  self.SACBadge = SACBadge;
}
