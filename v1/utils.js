/**
 * utils.js
 * -----------------------------------------------------------------------
 * Pure, stateless helper functions shared across the extension.
 * Loaded as a classic script everywhere (importScripts in the service
 * worker, <script> tag in popup.html/options.html, and as part of the
 * content_scripts array on the greytHR page).
 * -----------------------------------------------------------------------
 */

const SACUtils = (() => {
  /**
   * Format a Date object as YYYY-MM-DD (local time, not UTC) — matches
   * the format expected by the greytHR APIs.
   */
  function formatDateISO(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /**
   * Parse a "HH:MM" time string (as returned by greytHR) into total
   * minutes since midnight. Returns null for invalid/missing input.
   */
  function timeStringToMinutes(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    const hours = parseInt(match[1], 10);
    const mins = parseInt(match[2], 10);
    if (Number.isNaN(hours) || Number.isNaN(mins)) return null;
    return hours * 60 + mins;
  }

  /**
   * Parse an "HH:MM" duration string (e.g. totalWorkHrs) into total
   * minutes. Handles null/undefined gracefully -> returns 0.
   */
  function durationStringToMinutes(durationStr) {
    if (!durationStr || typeof durationStr !== 'string') return 0;
    const match = durationStr.trim().match(/^(\d{1,3}):(\d{2})/);
    if (!match) return 0;
    const hours = parseInt(match[1], 10);
    const mins = parseInt(match[2], 10);
    if (Number.isNaN(hours) || Number.isNaN(mins)) return 0;
    return hours * 60 + mins;
  }

  /** Convert total minutes into a "Xh Ym" human readable string. */
  function minutesToHM(totalMinutes) {
    if (totalMinutes === null || totalMinutes === undefined || Number.isNaN(totalMinutes)) {
      return '--';
    }
    const sign = totalMinutes < 0 ? '-' : '';
    const abs = Math.abs(Math.round(totalMinutes));
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    if (h === 0) return `${sign}${m}m`;
    return `${sign}${h}h ${m}m`;
  }

  /** Convert total minutes into "HH:MM:SS" for a live-ticking timer display. */
  function secondsToHMS(totalSeconds) {
    const abs = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    const s = abs % 60;
    return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  }

  /** Format total minutes as "HH:MM" (zero padded), used to mirror API style. */
  function minutesToHHMM(totalMinutes) {
    if (totalMinutes === null || totalMinutes === undefined || Number.isNaN(totalMinutes)) {
      return '--:--';
    }
    const abs = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /** Safe getter — returns fallback for null/undefined/empty string. */
  function orDash(value, fallback = '—') {
    if (value === null || value === undefined || value === '') return fallback;
    return value;
  }

  /**
   * Debounce a function call.
   */
  function debounce(fn, waitMs = 200) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), waitMs);
    };
  }

  /**
   * Retry an async function with exponential backoff.
   * @param {Function} fn - async function to run
   * @param {number} retries - max retry attempts
   * @param {number} baseDelayMs - base delay, doubled each retry
   */
  async function retryWithBackoff(fn, retries = 3, baseDelayMs = 800) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        // Don't retry on auth errors — retrying won't help.
        if (err && (err.status === 401 || err.status === 403)) throw err;
        if (attempt < retries) {
          const delay = baseDelayMs * 2 ** attempt;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }
    throw lastError;
  }

  /** Format a Date object into a friendly "Last updated" label, e.g. "2:41:09 PM". */
  function formatTimeLabel(date = new Date()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  /**
 * greytHR returns swipe timestamps in UTC.
 * Convert them to IST.
 */
function formatSwipeDateTime(value, withSeconds = false) {

  if (!value) return "—";

  const utc = new Date(value + "Z");

  return utc.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
    hour12: true
  });

}

  /** Escape a string for safe insertion as text content (defense-in-depth). */
  function escapeHTML(str) {
    if (typeof str !== 'string') return str;
    const div = { textContent: str };
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /** Convert an array of swipe records into a CSV string. */
  function arrayToCSV(headers, rows) {
    const escapeCell = (cell) => {
      const s = String(cell ?? '');
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [headers.map(escapeCell).join(',')];
    for (const row of rows) {
      lines.push(row.map(escapeCell).join(','));
    }
    return lines.join('\n');
  }

  /** Trigger a browser download for a text blob (used for CSV export). */
  function downloadTextFile(filename, content, mime = 'text/csv') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /** Detect whether the OS/browser is currently in dark mode. */
  function systemPrefersDark() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  /** Clamp a number between min and max. */
  function clamp(n, min, max) {
    return Math.min(Math.max(n, min), max);
  }

  return {
    formatDateISO,
    timeStringToMinutes,
    durationStringToMinutes,
    minutesToHM,
    secondsToHMS,
    minutesToHHMM,
    orDash,
    debounce,
    retryWithBackoff,
    formatTimeLabel,
    formatSwipeDateTime,
    escapeHTML,
    arrayToCSV,
    downloadTextFile,
    systemPrefersDark,
    clamp
  };
})();

if (typeof self !== 'undefined') {
  self.SACUtils = SACUtils;
}
