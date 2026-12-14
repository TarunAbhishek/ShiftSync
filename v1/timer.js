/**
 * timer.js
 * -----------------------------------------------------------------------
 * Two responsibilities, kept in one file since they're tightly related:
 *
 * 1. SACAttendanceCalc — PURE calculation functions (no timers, no DOM).
 *    Safe to use in the background service worker (for badge text) AND
 *    in the popup (for rendering + live countdown math).
 *
 * 2. SACLiveTimer — a lightweight class that ticks every second using
 *    setInterval, calling back with freshly recalculated values. This is
 *    ONLY used in the popup (service workers / MV3 do not keep
 *    setInterval alive reliably, so live per-second ticking lives in the
 *    popup while it's open; the badge itself is updated once per minute
 *    via chrome.alarms from the background, which is accurate enough for
 *    a badge).
 * -----------------------------------------------------------------------
 */

const SACAttendanceCalc = (() => {
  const U = self.SACUtils;

  /**
   * Determine whether the employee is currently "punched in" based on
   * the day info: if firstInTime exists but lastOutTime does not (or the
   * last swipe direction is IN), they are considered currently working.
   */
function isCurrentlyIn(dayInfo, swipes) {
  if (!dayInfo) return false;

  const info = dayInfo.empExtInfo || {};

  // greytHR now returns:
  // {
  //   swipe: [...],
  //   swipePairs: [...]
  // }

  const swipeList = Array.isArray(swipes)
    ? swipes
    : (swipes && Array.isArray(swipes.swipe))
      ? swipes.swipe
      : [];

  if (swipeList.length > 0) {
    const last = swipeList[swipeList.length - 1];

    // greytHR:
    // 1 = IN
    // 0 = OUT
    if (typeof last.inOutIndicator === "number") {
      return last.inOutIndicator === 1;
    }

    // Older API compatibility
    const dir = (last.direction || last.type || "").toUpperCase();
    if (dir) {
      return dir === "IN";
    }
  }

  return !!info.firstInTime && !info.lastOutTime;
}

  /**
   * Compute "live" actual worked minutes.
   * Base = actualWorkHrs from the last API snapshot.
   * If currently IN, add elapsed seconds since the snapshot was fetched.
   */
function computeLiveActualMinutes(dayInfo, currentlyIn, snapshotFetchedAtMs, nowMs, swipes) {

  // If we don't have swipe data, fall back.
  if (!swipes) {
    const info = (dayInfo && dayInfo.empExtInfo) || {};
    return U.durationStringToMinutes(info.actualWorkHrs);
  }

  const swipePairs = Array.isArray(swipes.swipePairs)
      ? swipes.swipePairs
      : [];

  // Sum all completed sessions.
  let completedSeconds = 0;

  swipePairs.forEach(pair => {
      completedSeconds += pair.actualHours || 0;
  });

  // If currently OUT, no live session.
  if (!currentlyIn) {
      return completedSeconds / 60;
  }

  const swipeList = Array.isArray(swipes.swipe)
      ? swipes.swipe
      : [];

  // Find last IN swipe.
  let lastIn = null;

  for (let i = swipeList.length - 1; i >= 0; i--) {

      if (swipeList[i].inOutIndicator === 1) {
          lastIn = swipeList[i];
          break;
      }

  }

  if (!lastIn) {
      return completedSeconds / 60;
  }

  // IMPORTANT:
  // greytHR returns UTC.
  const lastInUtc = new Date(lastIn.punchDateTime + "Z");

  const liveSeconds =
      Math.max(
          0,
          Math.floor(
              (nowMs - lastInUtc.getTime()) / 1000
          )
      );

  return (completedSeconds + liveSeconds) / 60;

}

  /** Remaining minutes until target is reached. Never negative. */
  function computeRemainingMinutes(liveActualMinutes, targetHours) {
    const targetMinutes = targetHours * 60;
    return Math.max(0, targetMinutes - liveActualMinutes);
  }

  /** Whether the target has been met/exceeded. */
  function isTargetComplete(liveActualMinutes, targetHours) {
    return liveActualMinutes >= targetHours * 60;
  }

  /**
   * Expected logout time = now + remaining minutes (only meaningful while
   * currently IN and target not yet reached). Returns a Date or null.
   */
  function computeExpectedLogout(remainingMinutes, currentlyIn, targetReached, nowDate = new Date()) {
    if (!currentlyIn || targetReached) return null;
    return new Date(nowDate.getTime() + remainingMinutes * 60000);
  }

  /** Format a Date as a friendly "6:45 PM" style string. */
  function formatClockTime(date) {
    if (!date) return '--:--';
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  /**
   * Build a complete "view model" the popup can render directly,
   * combining raw API day info + swipes + settings + current time.
   */
  function buildViewModel({ dayInfo, swipes, settings, snapshotFetchedAtMs, nowMs = Date.now() }) {
    const info = (dayInfo && dayInfo.empExtInfo) || {};
    const swipeList =
  Array.isArray(swipes)
    ? swipes
    : (swipes && Array.isArray(swipes.swipe))
      ? swipes.swipe
      : [];

const firstSwipe = swipeList.find(s => s.inOutIndicator === 1);

const lastOutSwipe = [...swipeList]
  .reverse()
  .find(s => s.inOutIndicator === 0);

const formatSwipeTime = (value) => {
  return U.formatSwipeDateTime(value);
};
    const currentlyIn = isCurrentlyIn(dayInfo, swipes);
    const liveActualMinutes = computeLiveActualMinutes(
  dayInfo,
  currentlyIn,
  snapshotFetchedAtMs,
  nowMs,
  swipes
);
    const targetHours = settings?.targetHours ?? 8;
    const remainingMinutes = computeRemainingMinutes(liveActualMinutes, targetHours);
    const targetReached = isTargetComplete(liveActualMinutes, targetHours);
    const expectedLogout = computeExpectedLogout(remainingMinutes, currentlyIn, targetReached, new Date(nowMs));

    return {
      date: dayInfo?.date || U.formatDateISO(new Date(nowMs)),
      status: currentlyIn ? 'Present (Working)' : info.firstInTime ? 'Present' : 'Not Marked',
      currentlyIn,
firstInTime:
  info.firstInTime ||
  formatSwipeTime(firstSwipe?.punchDateTime),

lastOutTime:
  info.lastOutTime ||
  (lastOutSwipe
      ? formatSwipeTime(lastOutSwipe.punchDateTime)
      : currentlyIn
          ? "Still working"
          : "—"),
      totalWorkHrs: U.orDash(info.totalWorkHrs),
      actualWorkHrs: U.minutesToHHMM(liveActualMinutes),
      breakHrs: U.orDash(info.breakHrs),
      shortFallHrs: U.orDash(info.shortFallHrs),
      excessWorkHrs: U.orDash(info.excessWorkHrs),
      shiftName: U.orDash(info.shiftName),
      schemeName: U.orDash(info.schemeName),
      remainingLabel: targetReached ? 'Completed' : U.minutesToHM(remainingMinutes),
      remainingMinutes,
      targetReached,
      targetHours,
      expectedLogoutLabel: expectedLogout ? formatClockTime(expectedLogout) : currentlyIn ? '—' : 'N/A',
      liveActualMinutes
    };
  }

  return {
    isCurrentlyIn,
    computeLiveActualMinutes,
    computeRemainingMinutes,
    isTargetComplete,
    computeExpectedLogout,
    formatClockTime,
    buildViewModel
  };
})();

/**
 * SACLiveTimer — ticks every second (popup-only) and invokes a callback
 * with a freshly-computed view model. Also triggers a lightweight API
 * refresh every `apiRefreshMs` (default 60s) via the provided callback,
 * WITHOUT resetting the local per-second ticking (per spec: "Do NOT
 * refresh the API every second... Timer should continue locally").
 */
class SACLiveTimer {
  /**
   * @param {Object} opts
   * @param {Function} opts.onTick - called every second with the view model
   * @param {Function} opts.onApiRefreshDue - called every apiRefreshMs
   * @param {number} opts.apiRefreshMs
   */
  constructor({ onTick, onApiRefreshDue, apiRefreshMs = self.SAC_CONSTANTS.API_REFRESH_MS }) {
    this.onTick = onTick;
    this.onApiRefreshDue = onApiRefreshDue;
    this.apiRefreshMs = apiRefreshMs;
    this._intervalId = null;
    this._msSinceLastApiRefresh = 0;
    this._context = null; // { dayInfo, swipes, settings, snapshotFetchedAtMs }
  }

  /** Provide the latest data snapshot the timer should compute against. */
  setContext(context) {
    this._context = context;
    this._msSinceLastApiRefresh = 0; // fresh data just arrived
  }

  start() {
    this.stop();
    this._intervalId = setInterval(() => this._tick(), self.SAC_CONSTANTS.TIMER_TICK_MS);
    this._tick(); // immediate first paint
  }

  stop() {
    if (this._intervalId) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }

  _tick() {
    if (!this._context) return;
    const vm = SACAttendanceCalc.buildViewModel(this._context);
    if (typeof this.onTick === 'function') this.onTick(vm);

    this._msSinceLastApiRefresh += self.SAC_CONSTANTS.TIMER_TICK_MS;
    if (this._msSinceLastApiRefresh >= this.apiRefreshMs) {
      this._msSinceLastApiRefresh = 0;
      if (typeof this.onApiRefreshDue === 'function') this.onApiRefreshDue();
    }
  }
}

if (typeof self !== 'undefined') {
  self.SACAttendanceCalc = SACAttendanceCalc;
  self.SACLiveTimer = SACLiveTimer;
}
