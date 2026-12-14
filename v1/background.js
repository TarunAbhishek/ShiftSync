/**
 * background.js
 * -----------------------------------------------------------------------
 * MV3 service worker. Responsibilities:
 *   1. Own the "source of truth" fetch cycle (API calls, caching).
 *   2. Run the alarms-based auto-refresh (chrome.alarms, since service
 *      workers can be killed and setInterval is not reliable).
 *   3. Keep the toolbar badge in sync.
 *   4. Fire the "target hours completed" notification once per day.
 *   5. Answer message requests from popup.js / content.js.
 *
 * Note: this is a CLASSIC (non-module) service worker so it can use
 * importScripts() to share plain globals with the other files — this
 * keeps the whole project dependency-free and simple to load unpacked.
 * -----------------------------------------------------------------------
 */

importScripts(
  'constants.js',
  'utils.js',
  'storage.js',
  'api.js',
  'timer.js',
  'badge.js',
  'notifications.js'
);

const C = self.SAC_CONSTANTS;

/** In-memory cache of the last successful fetch (survives until SW sleeps). */
let lastKnownState = null; // { dayInfo, swipes, snapshotFetchedAtMs, employeeId }

/* ------------------------------------------------------------------ */
/* Passive employee ID discovery                                       */
/* ------------------------------------------------------------------ */

/**
 * greytHR doesn't expose a clean "who am I" endpoint that doesn't already
 * require the employee ID. Instead, we passively watch the greytHR page's
 * OWN network requests (made by its own JS, not ours) and extract the
 * employee ID from URLs like `/latte/v3/attendance/info/601/day...`.
 * This satisfies "discover automatically instead of hardcoding" without
 * needing to guess a fragile, tenant-specific "current employee" endpoint.
 *
 * This only observes requests already being made by pages the user has
 * open on selectsysindia.greythr.com (per host_permissions) — it does not
 * read request bodies, headers, or cookies.
 */
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    const match = details.url.match(C.EMPLOYEE_ID_URL_PATTERN);
    if (match && match[1]) {
      self.SACStorage.getEmployeeId().then((existing) => {
        if (existing !== match[1]) {
          self.SACStorage.setEmployeeId(match[1]);
        }
      });
    }
  },
  { urls: [`${C.PORTAL_ORIGIN}/latte/v3/attendance/info/*`] }
);

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

chrome.runtime.onInstalled.addListener(async () => {
  await ensureAlarms();
  await refreshAttendanceCycle().catch((err) => console.warn('[SAC] initial refresh failed', err));
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await refreshAttendanceCycle().catch((err) => console.warn('[SAC] startup refresh failed', err));
});

/** (Re)create the alarms that drive auto-refresh + midnight reset. */
async function ensureAlarms() {
  const settings = await self.SACStorage.getSettings();
  await chrome.alarms.clear(C.ALARMS.AUTO_REFRESH);

  if (settings.autoRefreshEnabled) {
    chrome.alarms.create(C.ALARMS.AUTO_REFRESH, {
      periodInMinutes: Math.max(1, Math.round((settings.autoRefreshInterval || 60) / 60))
    });
  }

  // Reset the "notified today" + snapshot flags shortly after midnight.
  chrome.alarms.create(C.ALARMS.MIDNIGHT_RESET, { periodInMinutes: 15 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === C.ALARMS.AUTO_REFRESH) {
    refreshAttendanceCycle().catch((err) => console.warn('[SAC] alarm refresh failed', err));
  }
  if (alarm.name === C.ALARMS.MIDNIGHT_RESET) {
    handleMidnightRolloverIfNeeded().catch((err) => console.warn('[SAC] midnight check failed', err));
  }
});

/** If the stored "last updated" date differs from today, reset daily flags. */
async function handleMidnightRolloverIfNeeded() {
  const lastUpdated = await self.SACStorage.getLastUpdated();
  if (!lastUpdated) return;
  const lastDate = self.SACUtils.formatDateISO(new Date(lastUpdated));
  const today = self.SACUtils.formatDateISO();
  if (lastDate !== today) {
    lastKnownState = null;
    await self.SACStorage.setNotifiedToday(false);
    await refreshAttendanceCycle().catch((err) => console.warn('[SAC] rollover refresh failed', err));
  }
}

/* ------------------------------------------------------------------ */
/* Core refresh cycle                                                  */
/* ------------------------------------------------------------------ */

/**
 * Full refresh cycle: resolve employee id -> fetch day info + swipes ->
 * cache -> update badge -> check notification threshold -> broadcast to
 * any open popup.
 */
async function refreshAttendanceCycle({ force = false } = {}) {
  const settings = await self.SACStorage.getSettings();
  const todayISO = self.SACUtils.formatDateISO();

  try {
    const empId = await self.SACApi.resolveEmployeeId();
    const [dayInfo, swipes] = await Promise.all([
      self.SACApi.getDayAttendance(empId, todayISO),
      self.SACApi.getSwipes(empId, todayISO)
    ]);

    const snapshotFetchedAtMs = Date.now();
    lastKnownState = { dayInfo, swipes, snapshotFetchedAtMs, employeeId: empId };

    await self.SACStorage.setTodaySnapshot(lastKnownState);
    await self.SACStorage.setLastUpdated(snapshotFetchedAtMs);
    await self.SACStorage.setCache(`day_${todayISO}`, dayInfo);
    if (swipes) await self.SACStorage.setCache(`swipes_${todayISO}`, swipes);

    const vm = self.SACAttendanceCalc.buildViewModel({
      dayInfo,
      swipes,
      settings,
      snapshotFetchedAtMs
    });

    await self.SACBadge.updateFromViewModel(vm, settings);

    if (vm.targetReached) {
      await self.SACNotifications.notifyTargetCompleteOnce(settings, vm.targetHours);
    }

    broadcast({ type: C.MESSAGE_TYPES.ATTENDANCE_UPDATED, payload: { ok: true, vm } });
    return { ok: true, vm, dayInfo, swipes, employeeId: empId };
  } catch (err) {
    return handleRefreshError(err, settings);
  }
}

async function handleRefreshError(err, settings) {
  const detail = {
    status: err?.status ?? null,
    path: err?.path ?? null,
    message: err?.message ?? String(err)
  };

  if (err instanceof self.SACApiError || err?.name === 'SACApiError') {
    if (err.status === 401 || err.status === 403 || err.message === 'LOGIN_REQUIRED') {
      await self.SACBadge.showLoginRequired();
      broadcast({ type: C.MESSAGE_TYPES.LOGIN_REQUIRED });
      return { ok: false, reason: 'LOGIN_REQUIRED', detail };
    }
    if (err.message === 'NETWORK_FAILURE') {
      await self.SACBadge.showError();
      broadcast({ type: C.MESSAGE_TYPES.ATTENDANCE_UPDATED, payload: { ok: false, reason: 'NETWORK_FAILURE', detail } });
      return { ok: false, reason: 'NETWORK_FAILURE', detail };
    }
    await self.SACBadge.showError();
    broadcast({ type: C.MESSAGE_TYPES.ATTENDANCE_UPDATED, payload: { ok: false, reason: err.message, detail } });
    return { ok: false, reason: err.message, detail };
  }
  console.error('[SAC] unexpected error', err);
  await self.SACBadge.showError();
  return { ok: false, reason: 'UNKNOWN_ERROR', detail };
}

/** Send a message to any listening popup/content scripts (ignores "no receiver" errors). */
function broadcast(message) {
  chrome.runtime.sendMessage(message).catch(() => {
    /* No popup open — expected, safe to ignore. */
  });
}

/* ------------------------------------------------------------------ */
/* Weekly / Monthly summaries                                          */
/* ------------------------------------------------------------------ */

function startOfWeekISO(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sunday
  const diff = day === 0 ? -6 : 1 - day; // Monday as start of week
  d.setDate(d.getDate() + diff);
  return self.SACUtils.formatDateISO(d);
}

function startOfMonthISO(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), 1);
  return self.SACUtils.formatDateISO(d);
}

/**
 * Build a weekly or monthly summary. Prefers the confirmed insights API
 * if the tenant's response shape matches what we expect; otherwise falls
 * back to iterating day-by-day (bounded to avoid hammering the API —
 * max 31 requests for a month).
 */
async function buildSummary(kind) {
  const settings = await self.SACStorage.getSettings();
  const empId = await self.SACApi.resolveEmployeeId();
  const today = new Date();
  const fromISO = kind === 'weekly' ? startOfWeekISO(today) : startOfMonthISO(today);

  const cacheKey = `summary_${kind}_${fromISO}`;
  const cached = await self.SACStorage.getCache(cacheKey, 5 * 60 * 1000);
  if (cached) return cached;

  const insightsData = await self.SACApi.getAttendanceInsights(empId, fromISO);

  // Defensive shape handling — the exact response shape for this endpoint
  // hasn't been fully confirmed for every greytHR tenant, so we check
  // several plausible shapes before falling back to day-by-day fetching.
  let days = [];
  if (Array.isArray(insightsData)) {
    days = insightsData;
  } else if (insightsData && Array.isArray(insightsData.days)) {
    days = insightsData.days;
  } else if (insightsData && Array.isArray(insightsData.attendanceList)) {
    days = insightsData.attendanceList;
  } else if (insightsData && Array.isArray(insightsData.dailyAttendance)) {
    days = insightsData.dailyAttendance;
  } else {
    // Fallback: iterate day by day (bounded).
    const from = new Date(fromISO);
    const dates = [];
    for (let d = new Date(from); d <= today; d.setDate(d.getDate() + 1)) {
      dates.push(self.SACUtils.formatDateISO(d));
    }
    const bounded = dates.slice(-31);
    const results = await Promise.all(
      bounded.map((dateISO) =>
        self.SACApi.getDayAttendance(empId, dateISO).catch(() => null)
      )
    );
    days = results.filter(Boolean);
  }

  const summary = summarizeDays(days, settings.targetHours);
  await self.SACStorage.setCache(cacheKey, summary);
  return summary;
}

/** Reduce a list of raw day-info objects into aggregate summary stats. */
function summarizeDays(days, targetHours) {
  const U = self.SACUtils;
  let totalActual = 0;
  let totalWork = 0;
  let countedDays = 0;
  let penaltyDays = 0;
  let exceptionDays = 0;
  let lateArrivals = 0;
  let earlyLogouts = 0;
  const dailyBreakdown = [];

  for (const d of days) {
    const info = d.empExtInfo || d;
    if (!info) continue;
    const actualMin = U.durationStringToMinutes(info.actualWorkHrs);
    const workMin = U.durationStringToMinutes(info.totalWorkHrs);
    const shortfall = U.durationStringToMinutes(info.shortFallHrs);
    if (!info.firstInTime && actualMin === 0) continue; // skip empty/non-working days

    countedDays += 1;
    totalActual += actualMin;
    totalWork += workMin;
    if (shortfall > 0) penaltyDays += 1;
    if (info.exception || info.isException) exceptionDays += 1;

    const inMin = U.timeStringToMinutes(info.firstInTime);
    if (inMin !== null && inMin > 10 * 60 + 15) lateArrivals += 1; // after 10:15

    const outMin = U.timeStringToMinutes(info.lastOutTime);
    if (outMin !== null && actualMin < targetHours * 60) earlyLogouts += 1;

    dailyBreakdown.push({
      date: d.date || null,
      firstInTime: U.orDash(info.firstInTime),
      lastOutTime: U.orDash(info.lastOutTime),
      actualWorkHrs: U.orDash(info.actualWorkHrs),
      shortFallHrs: U.orDash(info.shortFallHrs)
    });
  }

  return {
    countedDays,
    averageActualMinutes: countedDays ? totalActual / countedDays : 0,
    averageWorkMinutes: countedDays ? totalWork / countedDays : 0,
    totalActualMinutes: totalActual,
    totalWorkMinutes: totalWork,
    penaltyDays,
    exceptionDays,
    lateArrivals,
    earlyLogouts,
    dailyBreakdown,
    generatedAt: Date.now()
  };
}

/* ------------------------------------------------------------------ */
/* Message router                                                      */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, reason: err?.message || 'UNKNOWN_ERROR' }));
  return true; // keep the message channel open for the async response
});

async function handleMessage(message) {
  switch (message?.type) {
    case C.MESSAGE_TYPES.GET_ATTENDANCE: {
      if (lastKnownState && !message.force) {
        const settings = await self.SACStorage.getSettings();
        const vm = self.SACAttendanceCalc.buildViewModel({ ...lastKnownState, settings });
        return { ok: true, vm, dayInfo: lastKnownState.dayInfo, swipes: lastKnownState.swipes };
      }
      return refreshAttendanceCycle();
    }
    case C.MESSAGE_TYPES.FORCE_REFRESH:
      return refreshAttendanceCycle({ force: true });
    case C.MESSAGE_TYPES.GET_SETTINGS:
      return { ok: true, settings: await self.SACStorage.getSettings() };
    case C.MESSAGE_TYPES.SETTINGS_UPDATED:
      await ensureAlarms();
      await refreshAttendanceCycle();
      return { ok: true };
    case C.MESSAGE_TYPES.GET_WEEKLY_SUMMARY:
      return { ok: true, summary: await buildSummary('weekly') };
    case C.MESSAGE_TYPES.GET_MONTHLY_SUMMARY:
      return { ok: true, summary: await buildSummary('monthly') };
    default:
      return { ok: false, reason: 'UNKNOWN_MESSAGE_TYPE' };
  }
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                   */
/* ------------------------------------------------------------------ */

chrome.commands.onCommand.addListener((command) => {
  if (command === 'refresh-attendance') {
    refreshAttendanceCycle({ force: true }).catch((err) => console.warn('[SAC] shortcut refresh failed', err));
  }
});
