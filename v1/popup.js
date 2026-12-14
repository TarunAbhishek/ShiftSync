/**
 * popup.js
 * -----------------------------------------------------------------------
 * Popup controller. Talks to background.js via chrome.runtime messaging
 * (never calls the greytHR API directly — background.js owns that so
 * the cache/badge/notification state stays consistent even when the
 * popup is closed).
 * -----------------------------------------------------------------------
 */

const C = self.SAC_CONSTANTS;
const U = self.SACUtils;

/** Central state for the popup instance. */
const state = {
  settings: null,
  dayInfo: null,
  swipes: null,
  snapshotFetchedAtMs: null,
  liveTimer: null,
  currentRange: 'weekly',
  pinned: false
};

/* ------------------------------------------------------------------ */
/* Boot                                                                 */
/* ------------------------------------------------------------------ */

document.addEventListener('DOMContentLoaded', init);

async function init() {
  bindStaticEvents();
  state.settings = await sendMessage({ type: C.MESSAGE_TYPES.GET_SETTINGS }).then((r) => r.settings);
  applyTheme(state.settings.theme);
  watchSystemTheme();
  updateOfflineIndicator();
  window.addEventListener('online', updateOfflineIndicator);
  window.addEventListener('offline', updateOfflineIndicator);

  chrome.runtime.onMessage.addListener(handleBackgroundMessage);

  await loadToday({ useCacheFirst: true });
}

function bindStaticEvents() {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('.segmented-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchRange(btn.dataset.range));
  });

  $('#optionsBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#pinBtn').addEventListener('click', togglePin);
  $('#openGreytHRBtn').addEventListener('click', () => chrome.tabs.create({ url: C.PORTAL_ORIGIN }));
  $('#openPortalBtn').addEventListener('click', () => chrome.tabs.create({ url: C.ATTENDANCE_PAGE_URL }));
  $('#retryBtn').addEventListener('click', () => loadToday({ force: true }));
  $('#openAttendancePageBtn').addEventListener('click', () => chrome.tabs.create({ url: C.ATTENDANCE_PAGE_URL }));
  $('#toggleDetailsBtn').addEventListener('click', toggleErrorDetails);
  $('#refreshBtn').addEventListener('click', () => loadToday({ force: true, showToast: true }));
  $('#copySummaryBtn').addEventListener('click', copySummaryToClipboard);
  $('#exportTodayCsvBtn').addEventListener('click', exportTodayCSV);
  $('#exportMonthlyCsvBtn').addEventListener('click', exportMonthlyCSV);
  $('#swipeSearch').addEventListener('input', U.debounce(renderSwipeFilter, 120));

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      loadToday({ force: true, showToast: true });
    }
  });
}

function $(sel) { return document.querySelector(sel); }

/* ------------------------------------------------------------------ */
/* Theme                                                                */
/* ------------------------------------------------------------------ */

function applyTheme(theme) {
  const root = document.documentElement;
  const useDark = theme === 'dark' || (theme === 'auto' && U.systemPrefersDark());
  root.classList.toggle('theme-dark', useDark);
  root.classList.toggle('high-contrast', !!state.settings?.highContrast);
}

function watchSystemTheme() {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => {
    if (state.settings?.theme === 'auto') applyTheme('auto');
  });
}

/* ------------------------------------------------------------------ */
/* Messaging helpers                                                    */
/* ------------------------------------------------------------------ */

function sendMessage(message) {
  return chrome.runtime.sendMessage(message).catch((err) => {
    console.warn('[popup] sendMessage failed', err);
    return { ok: false, reason: 'MESSAGE_FAILED' };
  });
}

function handleBackgroundMessage(message) {
  if (message?.type === C.MESSAGE_TYPES.LOGIN_REQUIRED) {
    showView('loginRequiredView');
  }
  if (message?.type === C.MESSAGE_TYPES.ATTENDANCE_UPDATED) {
    if (message.payload?.ok) {
      hydrateFromBackgroundPayload(message.payload);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Today tab: data loading                                             */
/* ------------------------------------------------------------------ */

async function loadToday({ force = false, useCacheFirst = false, showToast = false } = {}) {
  if (useCacheFirst) {
    const snapshot = await self.SACStorage.getTodaySnapshot();
    if (snapshot) {
      state.dayInfo = snapshot.dayInfo;
      state.swipes = snapshot.swipes;
      state.snapshotFetchedAtMs = snapshot.snapshotFetchedAtMs;
      showView('todayView');
      renderToday();
      startLiveTimer();
    } else {
      showView('skeletonView');
    }
  } else {
    showView('skeletonView');
  }

  const response = await sendMessage({ type: C.MESSAGE_TYPES.GET_ATTENDANCE, force });

  if (!response || response.ok === false) {
    handleLoadFailure(response);
    return;
  }

  hydrateFromBackgroundPayload({ vm: response.vm, dayInfo: response.dayInfo, swipes: response.swipes });
  if (showToast) toast('Attendance refreshed', 'success');
}

function hydrateFromBackgroundPayload(payload) {
  if (payload.dayInfo !== undefined) state.dayInfo = payload.dayInfo;
  if (payload.swipes !== undefined) state.swipes = payload.swipes;
  state.snapshotFetchedAtMs = Date.now();
  showView('todayView');
  renderToday();
  startLiveTimer();
}

function handleLoadFailure(response) {
  const reason = response?.reason || 'UNKNOWN_ERROR';
  if (reason === 'LOGIN_REQUIRED') {
    showView('loginRequiredView');
    return;
  }
  const messages = {
    NETWORK_FAILURE: 'No connection to greytHR. Check your internet and try again.',
    SERVER_ERROR: 'greytHR is having issues right now. Please try again shortly.',
    EMPLOYEE_ID_NOT_FOUND:
      "We haven't detected your employee ID yet. Open the Attendance Info page in greytHR once (so we can detect it automatically), then click Retry.",
    UNKNOWN_ERROR: 'Something unexpected happened.'
  };
  $('#errorTitle').textContent = reason === 'SERVER_ERROR' ? 'greytHR server error' : 'Connection problem';
  $('#errorMessage').textContent = messages[reason] || `API responded with: ${reason}`;
  $('#openAttendancePageBtn').hidden = reason !== 'EMPLOYEE_ID_NOT_FOUND';

  const d = response?.detail;
  $('#errorDetails').textContent = d
    ? `reason: ${reason}\nhttp status: ${d.status ?? 'n/a'}\nendpoint: ${d.path ?? 'n/a'}\nraw message: ${d.message ?? 'n/a'}`
    : `reason: ${reason}`;
  $('#errorDetails').hidden = true;
  $('#toggleDetailsBtn').textContent = 'Show details';

  showView('errorView');
}

function toggleErrorDetails() {
  const el = $('#errorDetails');
  el.hidden = !el.hidden;
  $('#toggleDetailsBtn').textContent = el.hidden ? 'Show details' : 'Hide details';
}

/* ------------------------------------------------------------------ */
/* View switching                                                       */
/* ------------------------------------------------------------------ */

function showView(id) {
  ['loginRequiredView', 'errorView', 'skeletonView', 'todayView'].forEach((v) => {
    $(`#${v}`).hidden = v !== id;
  });
  // Insights view is controlled independently by tab switching, but if
  // we're showing an error/login/skeleton state we should hide it too.
  if (id !== 'todayView') {
    $('#insightsView').hidden = true;
  }
}

function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });

  if (tabName === 'today') {
    $('#insightsView').hidden = true;
    // Restore whichever "today" state was last valid.
    const visible = ['loginRequiredView', 'errorView', 'skeletonView', 'todayView'].find(
      (v) => !$(`#${v}`).hidden
    );
    if (!visible) showView('todayView');
  } else {
    ['loginRequiredView', 'errorView', 'skeletonView', 'todayView'].forEach((v) => {
      $(`#${v}`).hidden = true;
    });
    $('#insightsView').hidden = false;
    loadInsights();
  }
}

function switchRange(range) {
  state.currentRange = range;
  document.querySelectorAll('.segmented-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.range === range);
  });
  $('#summaryTitle').textContent = range === 'weekly' ? 'Weekly Summary' : 'Monthly Summary';
  loadInsights();
}

/* ------------------------------------------------------------------ */
/* Rendering: Today                                                     */
/* ------------------------------------------------------------------ */

function buildViewModelNow() {
  return self.SACAttendanceCalc.buildViewModel({
    dayInfo: state.dayInfo,
    swipes: state.swipes,
    settings: state.settings,
    snapshotFetchedAtMs: state.snapshotFetchedAtMs
  });
}

function renderToday() {
  const vm = buildViewModelNow();
  renderHero(vm);
  renderStats(vm);
  renderSwipes();
  renderLastUpdated();
  $('#empIdLabel').textContent = state.dayInfo?.empExtInfo ? 'Synced ✓' : '';
}

function renderHero(vm) {
  $('#statusText').textContent = vm.status;
  $('#targetHoursLabel').textContent = `${vm.targetHours}h`;
  $('#expectedLogout').textContent = vm.expectedLogoutLabel;
  $('#remainingLabel').textContent = vm.remainingLabel === 'Completed' ? 'Completed 🎉' : `${vm.remainingLabel} left`;

  const dot = $('#statusDot');
  dot.classList.remove('on', 'off', 'warn');
  if (vm.targetReached) dot.classList.add('off');
  else if (vm.currentlyIn) dot.classList.add('on');
  else dot.classList.add('warn');

  const pct = U.clamp((vm.liveActualMinutes / (vm.targetHours * 60)) * 100, 0, 100);
  $('#progressFill').style.width = `${pct}%`;
}

function renderStats(vm) {
  $('#firstInTime').textContent = vm.firstInTime;
  $('#lastOutTime').textContent = vm.lastOutTime;
  $('#totalWorkHrs').textContent = vm.totalWorkHrs;
  $('#actualWorkHrs').textContent = vm.actualWorkHrs;
  $('#breakHrs').textContent = vm.breakHrs;
  $('#shortFallHrs').textContent = vm.shortFallHrs;
  $('#excessWorkHrs').textContent = vm.excessWorkHrs;
  $('#shiftName').textContent = vm.shiftName;
  $('#schemeName').textContent = vm.schemeName;
}

function renderLastUpdated() {
  const label = state.snapshotFetchedAtMs
    ? `Last updated: ${U.formatTimeLabel(new Date(state.snapshotFetchedAtMs))}`
    : 'Last updated: —';
  $('#lastUpdatedLabel').textContent = label;
}

/* ---- Swipe history ---- */

function normalizeSwipes() {

  if (!state.swipes) return [];

  // New greytHR response
  const list = Array.isArray(state.swipes)
      ? state.swipes
      : Array.isArray(state.swipes.swipe)
          ? state.swipes.swipe
          : [];

  return list.map((s) => {

      const dt = new Date(s.punchDateTime);

      return {
          raw: s,

          time: U.formatSwipeDateTime(
    s.punchDateTime,
    true
),

          direction:
              s.inOutIndicator === 1
                  ? 'IN'
                  : 'OUT',

          door: s.doorName || ''
      };

  });

}

function renderSwipeFilter() {
  renderSwipes();
}

function renderSwipes() {
  const list = $('#swipeList');
  const query = ($('#swipeSearch').value || '').trim().toLowerCase();
  const swipes = normalizeSwipes();
  const filtered = query
    ? swipes.filter((s) => `${s.time} ${s.direction}`.toLowerCase().includes(query))
    : swipes;

  list.innerHTML = '';
  $('#swipeEmpty').hidden = filtered.length > 0;

  for (const s of filtered) {
    const li = document.createElement('li');
    li.className = 'swipe-item';
    const timeSpan = document.createElement('span');
    timeSpan.className = 'swipe-time';
    timeSpan.textContent = s.time;
    const badge = document.createElement('span');
    badge.className = `swipe-badge ${s.direction === 'OUT' ? 'out' : 'in'}`;
    badge.textContent = s.direction === 'OUT' ? 'OUT' : 'IN';
    li.append(timeSpan, badge);
    list.appendChild(li);
  }
}

/* ------------------------------------------------------------------ */
/* Live timer                                                           */
/* ------------------------------------------------------------------ */

function startLiveTimer() {
  if (!state.liveTimer) {
    state.liveTimer = new self.SACLiveTimer({
      onTick: onTimerTick,
      onApiRefreshDue: () => loadToday({ force: true })
    });
  }
  state.liveTimer.setContext({
    dayInfo: state.dayInfo,
    swipes: state.swipes,
    settings: state.settings,
    snapshotFetchedAtMs: state.snapshotFetchedAtMs
  });
  state.liveTimer.start();
}

function onTimerTick(vm) {
  $('#liveTimerValue').textContent = U.secondsToHMS(vm.liveActualMinutes * 60);
  renderHero(vm);
}

/* ------------------------------------------------------------------ */
/* Insights tab                                                         */
/* ------------------------------------------------------------------ */

async function loadInsights() {
  const type =
    state.currentRange === 'weekly' ? C.MESSAGE_TYPES.GET_WEEKLY_SUMMARY : C.MESSAGE_TYPES.GET_MONTHLY_SUMMARY;
  const response = await sendMessage({ type });
  if (!response || !response.ok) {
    toast('Could not load summary', 'error');
    return;
  }
  renderInsights(response.summary);
}

function renderInsights(summary) {
  $('#avgWorkHrs').textContent = U.minutesToHHMM(summary.averageWorkMinutes);
  $('#avgActualHrs').textContent = U.minutesToHHMM(summary.averageActualMinutes);
  $('#countedDays').textContent = summary.countedDays;
  $('#penaltyDays').textContent = summary.penaltyDays;
  $('#exceptionDays').textContent = summary.exceptionDays;
  $('#lateArrivals').textContent = summary.lateArrivals;
  $('#earlyLogouts').textContent = summary.earlyLogouts;
  $('#holidayCount').textContent = '—'; // populated if holiday API available

  renderChart(summary.dailyBreakdown);
}

function renderChart(dailyBreakdown) {
  const wrap = $('#chartWrap');
  wrap.innerHTML = '';
  if (!dailyBreakdown || dailyBreakdown.length === 0) {
    wrap.innerHTML = '<p class="empty-inline">No data available for this period yet.</p>';
    return;
  }
  const maxMinutes = Math.max(
    ...dailyBreakdown.map((d) => U.durationStringToMinutes(d.actualWorkHrs)),
    8 * 60
  );
  dailyBreakdown.slice(-14).forEach((d) => {
    const minutes = U.durationStringToMinutes(d.actualWorkHrs);
    const heightPct = Math.max(3, (minutes / maxMinutes) * 100);
    const bar = document.createElement('div');
    bar.className = 'chart-bar';
    bar.style.height = `${heightPct}%`;
    bar.title = `${d.date || ''}: ${d.actualWorkHrs}`;
    wrap.appendChild(bar);
  });
}

/* ------------------------------------------------------------------ */
/* Actions: copy / export                                               */
/* ------------------------------------------------------------------ */

function copySummaryToClipboard() {
  const vm = buildViewModelNow();
  const lines = [
    `Attendance Summary — ${vm.date}`,
    `Status: ${vm.status}`,
    `First In: ${vm.firstInTime}`,
    `Last Out: ${vm.lastOutTime}`,
    `Worked Hours: ${vm.totalWorkHrs}`,
    `Actual Hours: ${vm.actualWorkHrs}`,
    `Break Hours: ${vm.breakHrs}`,
    `Remaining: ${vm.remainingLabel}`,
    `Expected Logout: ${vm.expectedLogoutLabel}`,
    `Shift: ${vm.shiftName}`,
    `Scheme: ${vm.schemeName}`
  ];
  navigator.clipboard
    .writeText(lines.join('\n'))
    .then(() => toast('Summary copied to clipboard', 'success'))
    .catch(() => toast('Could not copy summary', 'error'));
}

function exportTodayCSV() {
  const vm = buildViewModelNow();
  const headers = ['Field', 'Value'];
  const rows = [
    ['Date', vm.date],
    ['Status', vm.status],
    ['First In', vm.firstInTime],
    ['Last Out', vm.lastOutTime],
    ['Worked Hours', vm.totalWorkHrs],
    ['Actual Hours', vm.actualWorkHrs],
    ['Break Hours', vm.breakHrs],
    ['Shortfall', vm.shortFallHrs],
    ['Excess Hours', vm.excessWorkHrs],
    ['Shift', vm.shiftName],
    ['Scheme', vm.schemeName]
  ];
  const csv = U.arrayToCSV(headers, rows);
  U.downloadTextFile(`attendance-${vm.date}.csv`, csv);
  toast('CSV exported', 'success');
}

async function exportMonthlyCSV() {
  const response = await sendMessage({ type: C.MESSAGE_TYPES.GET_MONTHLY_SUMMARY });
  if (!response || !response.ok) {
    toast('Could not export monthly CSV', 'error');
    return;
  }
  const headers = ['Date', 'First In', 'Last Out', 'Actual Hours', 'Shortfall'];
  const rows = response.summary.dailyBreakdown.map((d) => [
    d.date || '',
    d.firstInTime,
    d.lastOutTime,
    d.actualWorkHrs,
    d.shortFallHrs
  ]);
  const csv = U.arrayToCSV(headers, rows);
  U.downloadTextFile(`attendance-monthly-${U.formatDateISO()}.csv`, csv);
  toast('Monthly CSV exported', 'success');
}

/* ------------------------------------------------------------------ */
/* Pin popup                                                            */
/* ------------------------------------------------------------------ */

function togglePin() {
  state.pinned = !state.pinned;
  $('#pinBtn').classList.toggle('active', state.pinned);
  if (state.pinned) {
    toast('Pinned — this popup will try to stay open', 'success');
    // Chrome popups cannot truly be "pinned" open via extension APIs;
    // as a practical alternative we open the popup in its own tab so
    // it behaves like a persistent window until the user closes it.
    chrome.windows.create({
      url: chrome.runtime.getURL('popup.html'),
      type: 'popup',
      width: 420,
      height: 640
    });
  }
}

/* ------------------------------------------------------------------ */
/* Offline indicator                                                    */
/* ------------------------------------------------------------------ */

function updateOfflineIndicator() {
  $('#offlineIndicator').hidden = navigator.onLine;
}

/* ------------------------------------------------------------------ */
/* Toasts                                                               */
/* ------------------------------------------------------------------ */

function toast(message, kind = 'info') {
  const container = $('#toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 250);
  }, 2400);
}
