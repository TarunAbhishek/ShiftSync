/**
 * constants.js
 * -----------------------------------------------------------------------
 * Centralized configuration & constant values shared across the entire
 * extension (background, popup, content script, options page).
 *
 * IMPORTANT: This file is loaded as a classic script in some contexts
 * (content.js) and as an ES module in others (background.js / popup.js).
 * It intentionally avoids `export` syntax at the top level and instead
 * attaches everything to a single global-safe object `SAC_CONSTANTS`,
 * while also supporting ESM `export` for module contexts.
 * -----------------------------------------------------------------------
 */

const SAC_CONSTANTS = {
  // ---- Portal ----------------------------------------------------------
  PORTAL_ORIGIN: 'https://selectsysindia.greythr.com',
  PORTAL_HOME_URL: 'https://selectsysindia.greythr.com/v3/portal/ess/home',
  ATTENDANCE_PAGE_URL:
    'https://selectsysindia.greythr.com/v3/portal/ess/attendance/attendance-info',

  // ---- API endpoints (relative to PORTAL_ORIGIN) ------------------------
  API: {
    // NOTE: greytHR does not expose a standalone "get my employee id"
    // endpoint that doesn't already require the id. The employee ID is
    // instead discovered passively by background.js watching the page's
    // own network requests (see webRequest listener) — this constant is
    // kept only as a defensive fallback and may 404/500 on some tenants.
    CURRENT_EMPLOYEE_FALLBACK: (empId) => `/latte/v3/attendance/info/period/current?employee=${empId}`,
    ATTENDANCE_DAY: (empId, date) =>
      `/latte/v3/attendance/info/${empId}/day?attendanceDate=${date}`,
    SWIPES: (empId, date) =>
      `/latte/v3/attendance/info/${empId}/swipes?startDate=${date}&endDate=&systemSwipes=true&swipePairs=true`,
    ATTENDANCE_INSIGHTS: (empId, fromDate) =>
      `/latte/v3/attendance/info/${empId}/insights?startDate=${fromDate}&endDate=&shiftType=regular_shift&session=`,
    ATTENDANCE_CALENDAR: (empId, month, year) =>
      `/latte/v3/attendance/info/calendar/${month}/${year}/${empId}`,
    LEAVE_BALANCE: (empId) => `/leave/v2/employee/${empId}/leave-balance`,
    HOLIDAYS: '/holiday/v2/holidays'
  },

  // ---- Pattern used to passively sniff the employee ID out of the
  // page's own greytHR requests (see background.js webRequest listener).
  EMPLOYEE_ID_URL_PATTERN: /\/latte\/v3\/attendance\/info\/(\d+)\//,

  // ---- Storage keys -------------------------------------------------
  STORAGE_KEYS: {
    SETTINGS: 'sac_settings',
    CACHE_PREFIX: 'sac_cache_',
    TODAY_SNAPSHOT: 'sac_today_snapshot',
    NOTIFIED_TODAY: 'sac_notified_today',
    EMPLOYEE_ID: 'sac_employee_id',
    LAST_UPDATED: 'sac_last_updated'
  },

  // ---- Default settings (mirrors options.js) -----------------------
  DEFAULT_SETTINGS: {
    targetHours: 8,
    notificationsEnabled: true,
    autoRefreshEnabled: true,
    badgeEnabled: true,
    theme: 'auto', // auto | dark | light
    autoRefreshInterval: 60, // seconds
    highContrast: false
  },

  // ---- Alarms ---------------------------------------------------------
  ALARMS: {
    AUTO_REFRESH: 'sac_auto_refresh_alarm',
    MIDNIGHT_RESET: 'sac_midnight_reset_alarm'
  },

  // ---- Misc -------------------------------------------------------------
  TIMER_TICK_MS: 1000,
  API_REFRESH_MS: 60 * 1000,
  CACHE_TTL_MS: 55 * 1000, // slightly less than refresh interval
  DATE_FORMAT: 'YYYY-MM-DD',

  MESSAGE_TYPES: {
    GET_ATTENDANCE: 'SAC_GET_ATTENDANCE',
    FORCE_REFRESH: 'SAC_FORCE_REFRESH',
    ATTENDANCE_UPDATED: 'SAC_ATTENDANCE_UPDATED',
    GET_SETTINGS: 'SAC_GET_SETTINGS',
    SETTINGS_UPDATED: 'SAC_SETTINGS_UPDATED',
    GET_WEEKLY_SUMMARY: 'SAC_GET_WEEKLY_SUMMARY',
    GET_MONTHLY_SUMMARY: 'SAC_GET_MONTHLY_SUMMARY',
    LOGIN_REQUIRED: 'SAC_LOGIN_REQUIRED',
    PING_CONTENT: 'SAC_PING_CONTENT'
  }
};

// Support both `importScripts` (classic worker/content script) and ESM.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SAC_CONSTANTS;
}
// eslint-disable-next-line no-undef
if (typeof self !== 'undefined') {
  self.SAC_CONSTANTS = SAC_CONSTANTS;
}
