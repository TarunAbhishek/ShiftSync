/**
 * api.js
 * -----------------------------------------------------------------------
 * All network communication with the greytHR ESS Portal.
 *
 * IMPORTANT SECURITY NOTE:
 * - We NEVER handle, store, or transmit passwords or tokens.
 * - We rely entirely on `credentials: 'include'` so the browser attaches
 *   the user's EXISTING greytHR session cookies automatically (the same
 *   cookies set when the user logs into greythr.com normally).
 * - If there is no valid session, greytHR responds with 401/403, which we
 *   surface as a "login required" state — never with a fake login form.
 * -----------------------------------------------------------------------
 */

class SACApiError extends Error {
  constructor(message, status, path) {
    super(message);
    this.name = 'SACApiError';
    this.status = status;
    this.path = path || null;
  }
}

const SACApi = (() => {
  const C = self.SAC_CONSTANTS;
  const ORIGIN = C.PORTAL_ORIGIN;

  /**
   * Core fetch wrapper: always sends cookies, always expects JSON,
   * and normalizes error handling (401/403/5xx/network failure).
   */
  async function request(path, options = {}) {
    let response;
    try {
      response = await fetch(`${ORIGIN}${path}`, {
        method: options.method || 'GET',
        credentials: 'include', // <-- use existing greytHR session cookies
        headers: {
          Accept: 'application/json',
          ...(options.headers || {})
        },
        signal: options.signal
      });
    } catch (networkErr) {
      // fetch() throws TypeError on network failure / CORS / offline.
      throw new SACApiError('NETWORK_FAILURE', 0, path);
    }

    if (response.status === 401 || response.status === 403) {
      throw new SACApiError('LOGIN_REQUIRED', response.status, path);
    }
    if (response.status >= 500) {
      throw new SACApiError('SERVER_ERROR', response.status, path);
    }
    if (!response.ok) {
      throw new SACApiError(`HTTP_${response.status}`, response.status, path);
    }

    // Some greytHR endpoints may return empty bodies for "no data" days.
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new SACApiError('INVALID_JSON', response.status);
    }
  }

  /**
   * Quick, lightweight check: is the user currently logged into greytHR?
   * Uses whatever employee ID we currently have (cached/sniffed) against
   * a known-good endpoint. A 401/403 means logged out.
   */
  async function checkSession(empId) {
    if (!empId) return null; // unknown — no id to check with yet
    try {
      await request(C.API.CURRENT_EMPLOYEE_FALLBACK(empId));
      return true;
    } catch (err) {
      if (err instanceof SACApiError && (err.status === 401 || err.status === 403)) return false;
      // Any other failure (404/500/network) doesn't necessarily mean
      // logged out — treat as "unknown" rather than false.
      return null;
    }
  }

  /**
   * Resolve the employee ID.
   *
   * greytHR does not expose a clean "who am I" endpoint that doesn't
   * already require the ID, so the PRIMARY source of truth is the
   * employee ID passively discovered by background.js's webRequest
   * listener (extracted from the page's own `/attendance/info/{id}/...`
   * calls) and persisted via SACStorage. This function simply reads
   * that cached value.
   *
   * If nothing has been discovered yet (e.g. the user has never visited
   * the Attendance page in this session), we surface a clear, actionable
   * error rather than guessing.
   */
  async function resolveEmployeeId() {
    const cached = await self.SACStorage.getEmployeeId();
    if (cached) return cached;
    throw new SACApiError('EMPLOYEE_ID_NOT_FOUND', 0);
  }

  /** Fetch a single day's attendance info for the given employee + date. */
  async function getDayAttendance(empId, dateISO) {
    return request(C.API.ATTENDANCE_DAY(empId, dateISO));
  }

  /** Fetch raw swipe (in/out) records for a given day. */
  async function getSwipes(empId, dateISO) {
    try {
      return await request(C.API.SWIPES(empId, dateISO));
    } catch (err) {
      // Swipes endpoint shape may vary/not exist for all tenants; degrade gracefully.
      return null;
    }
  }

  /** Fetch attendance insights summary (used for weekly/monthly aggregates). */
  async function getAttendanceInsights(empId, fromISO) {
    try {
      return await request(C.API.ATTENDANCE_INSIGHTS(empId, fromISO));
    } catch (err) {
      return null;
    }
  }

  /** Fetch leave balance, if the tenant exposes this endpoint. */
  async function getLeaveBalance(empId) {
    try {
      return await request(C.API.LEAVE_BALANCE(empId));
    } catch (err) {
      return null; // Not fatal — leave balance is a "nice to have" widget.
    }
  }

  /** Fetch upcoming/organization holidays, if available. */
  async function getHolidays() {
    try {
      return await request(C.API.HOLIDAYS);
    } catch (err) {
      return null;
    }
  }

  return {
    SACApiError,
    checkSession,
    resolveEmployeeId,
    getDayAttendance,
    getSwipes,
    getAttendanceInsights,
    getLeaveBalance,
    getHolidays
  };
})();

if (typeof self !== 'undefined') {
  self.SACApi = SACApi;
  self.SACApiError = SACApiError;
}
