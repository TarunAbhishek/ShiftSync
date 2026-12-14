/**
 * storage.js
 * -----------------------------------------------------------------------
 * Thin, Promise-based wrapper around chrome.storage.sync / chrome.storage.local.
 *
 * - Settings (user preferences) -> chrome.storage.sync (small, roams with profile)
 * - Cache / snapshots / transient state -> chrome.storage.local (larger quota)
 * -----------------------------------------------------------------------
 */

const SACStorage = (() => {
  const K = self.SAC_CONSTANTS.STORAGE_KEYS;
  const DEFAULTS = self.SAC_CONSTANTS.DEFAULT_SETTINGS;

  /** Get user settings, merged with defaults so new fields always exist. */
  async function getSettings() {
    const result = await chrome.storage.sync.get(K.SETTINGS);
    return { ...DEFAULTS, ...(result[K.SETTINGS] || {}) };
  }

  /** Persist (partial) settings, merging with existing values. */
  async function saveSettings(partialSettings) {
    const current = await getSettings();
    const updated = { ...current, ...partialSettings };
    await chrome.storage.sync.set({ [K.SETTINGS]: updated });
    return updated;
  }

  /** Cache a generic API response with a timestamp, keyed by name. */
  async function setCache(key, value) {
    const cacheKey = `${K.CACHE_PREFIX}${key}`;
    await chrome.storage.local.set({
      [cacheKey]: { value, cachedAt: Date.now() }
    });
  }

  /** Retrieve a cached value if it exists and is not older than maxAgeMs. */
  async function getCache(key, maxAgeMs = self.SAC_CONSTANTS.CACHE_TTL_MS) {
    const cacheKey = `${K.CACHE_PREFIX}${key}`;
    const result = await chrome.storage.local.get(cacheKey);
    const entry = result[cacheKey];
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > maxAgeMs) return null;
    return entry.value;
  }

  /** Force-fetch a cached value regardless of age (used for offline fallback). */
  async function getStaleCache(key) {
    const cacheKey = `${K.CACHE_PREFIX}${key}`;
    const result = await chrome.storage.local.get(cacheKey);
    return result[cacheKey] || null; // { value, cachedAt }
  }

  async function setEmployeeId(id) {
    await chrome.storage.local.set({ [K.EMPLOYEE_ID]: id });
  }

  async function getEmployeeId() {
    const result = await chrome.storage.local.get(K.EMPLOYEE_ID);
    return result[K.EMPLOYEE_ID] || null;
  }

  async function setLastUpdated(timestamp = Date.now()) {
    await chrome.storage.local.set({ [K.LAST_UPDATED]: timestamp });
  }

  async function getLastUpdated() {
    const result = await chrome.storage.local.get(K.LAST_UPDATED);
    return result[K.LAST_UPDATED] || null;
  }

  /** Track whether the "8 hours completed" notification has fired today. */
  async function getNotifiedToday() {
    const result = await chrome.storage.local.get(K.NOTIFIED_TODAY);
    const entry = result[K.NOTIFIED_TODAY];
    const today = self.SACUtils.formatDateISO();
    if (!entry || entry.date !== today) return false;
    return !!entry.notified;
  }

  async function setNotifiedToday(notified = true) {
    const today = self.SACUtils.formatDateISO();
    await chrome.storage.local.set({ [K.NOTIFIED_TODAY]: { date: today, notified } });
  }

  /** Save today's full snapshot (used for offline / immediate popup paint). */
  async function setTodaySnapshot(snapshot) {
    await chrome.storage.local.set({ [K.TODAY_SNAPSHOT]: snapshot });
  }

  async function getTodaySnapshot() {
    const result = await chrome.storage.local.get(K.TODAY_SNAPSHOT);
    return result[K.TODAY_SNAPSHOT] || null;
  }

  /** Clear all cached/transient data (does not touch synced settings). */
  async function clearTransientData() {
    const all = await chrome.storage.local.get(null);
    const keysToRemove = Object.keys(all).filter(
      (k) => k.startsWith(K.CACHE_PREFIX) || k === K.TODAY_SNAPSHOT || k === K.NOTIFIED_TODAY
    );
    if (keysToRemove.length) await chrome.storage.local.remove(keysToRemove);
  }

  return {
    getSettings,
    saveSettings,
    setCache,
    getCache,
    getStaleCache,
    setEmployeeId,
    getEmployeeId,
    setLastUpdated,
    getLastUpdated,
    getNotifiedToday,
    setNotifiedToday,
    setTodaySnapshot,
    getTodaySnapshot,
    clearTransientData
  };
})();

if (typeof self !== 'undefined') {
  self.SACStorage = SACStorage;
}
