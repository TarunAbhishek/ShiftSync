/**
 * content.js
 * -----------------------------------------------------------------------
 * Runs on https://selectsysindia.greythr.com/*.
 *
 * Bonus feature: injects a small floating "Worked today" widget into the
 * page so the user can see their live timer without opening the popup.
 * This is intentionally lightweight — it does NOT re-implement the API
 * layer; it simply asks background.js for the latest view model and
 * ticks locally, exactly like the popup does.
 *
 * The widget is unobtrusive, dismissible, and remembers the dismissed
 * state per browser session (sessionStorage) so it doesn't nag the user
 * on every page load once closed.
 * -----------------------------------------------------------------------
 */

(function bootstrapFloatingWidget() {
  const DISMISS_KEY = 'sac_widget_dismissed';
  if (sessionStorage.getItem(DISMISS_KEY) === '1') return;

  // Respond to pings from the popup/background to confirm the content
  // script is alive on this tab (useful for future features).
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === self.SAC_CONSTANTS?.MESSAGE_TYPES?.PING_CONTENT) {
      sendResponse({ ok: true });
    }
  });

  let widgetEl = null;
  let valueEl = null;
  let tickInterval = null;
  let context = null; // { dayInfo, swipes, settings, snapshotFetchedAtMs }

  injectStyles();
  createWidget();
  requestData();

  // Keep the widget fresh: ask background for the latest snapshot every 60s.
  setInterval(requestData, 60 * 1000);

  function injectStyles() {
    const style = document.createElement('style');
    style.textContent = `
      #sac-floating-widget {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 2147483647;
        background: rgba(20, 24, 40, 0.85);
        color: #fff;
        font-family: 'Segoe UI', sans-serif;
        border-radius: 16px;
        padding: 10px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
        box-shadow: 0 10px 30px -10px rgba(0,0,0,0.5);
        backdrop-filter: blur(12px);
        border: 1px solid rgba(255,255,255,0.12);
        font-size: 13px;
        animation: sac-fade-in 0.3s ease both;
        cursor: default;
        user-select: none;
      }
      @keyframes sac-fade-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
      #sac-floating-widget .sac-dot { width: 8px; height: 8px; border-radius: 50%; background: #34d399; flex-shrink: 0; }
      #sac-floating-widget .sac-value { font-weight: 700; font-variant-numeric: tabular-nums; }
      #sac-floating-widget .sac-label { opacity: 0.7; font-size: 11px; }
      #sac-floating-widget .sac-close {
        background: transparent; border: none; color: rgba(255,255,255,0.6);
        cursor: pointer; font-size: 13px; padding: 0 0 0 6px; line-height: 1;
      }
      #sac-floating-widget .sac-close:hover { color: #fff; }
    `;
    document.documentElement.appendChild(style);
  }

  function createWidget() {
    widgetEl = document.createElement('div');
    widgetEl.id = 'sac-floating-widget';
    widgetEl.innerHTML = `
      <span class="sac-dot"></span>
      <span>
        <span class="sac-value">--:--:--</span>
        <span class="sac-label"> worked today</span>
      </span>
      <button class="sac-close" title="Dismiss" aria-label="Dismiss widget">✕</button>
    `;
    document.documentElement.appendChild(widgetEl);
    valueEl = widgetEl.querySelector('.sac-value');
    widgetEl.querySelector('.sac-close').addEventListener('click', dismissWidget);
  }

  function dismissWidget() {
    sessionStorage.setItem(DISMISS_KEY, '1');
    if (tickInterval) clearInterval(tickInterval);
    widgetEl?.remove();
  }

  async function requestData() {
    try {
      const [attendanceResp, settingsResp] = await Promise.all([
        chrome.runtime.sendMessage({ type: self.SAC_CONSTANTS.MESSAGE_TYPES.GET_ATTENDANCE }),
        chrome.runtime.sendMessage({ type: self.SAC_CONSTANTS.MESSAGE_TYPES.GET_SETTINGS })
      ]);

      if (!attendanceResp?.ok) return;

      context = {
        vm: attendanceResp.vm,
        dayInfo: attendanceResp.dayInfo,
        swipes: attendanceResp.swipes,
        settings: settingsResp?.settings,
        snapshotFetchedAtMs: Date.now()
      };

      startTicking();
    } catch (err) {
      // Extension context can be invalidated on reload — fail silently.
    }
  }

  function startTicking() {
    if (tickInterval) clearInterval(tickInterval);
    tick();
    tickInterval = setInterval(tick, 1000);
  }

  function tick() {
    if (!context || !widgetEl) return;

    const vm = context.vm;
    if (!vm || typeof vm.liveActualMinutes !== 'number') {
      valueEl.textContent = '--:--:--';
      return;
    }

    // Use the exact attendance value already calculated by background.js.
    // Continue locally each second only while currently punched IN.
    const elapsedSeconds = vm.currentlyIn
      ? Math.max(0, (Date.now() - context.snapshotFetchedAtMs) / 1000)
      : 0;

    valueEl.textContent = secondsToHMS(
      (vm.liveActualMinutes * 60) + elapsedSeconds
    );

    const dot = widgetEl.querySelector('.sac-dot');
    dot.style.background = vm.currentlyIn ? '#34d399' : '#9ca3af';
  }

  function durationToMinutes(str) {
    if (!str) return 0;
    const m = String(str).match(/^(\d{1,3}):(\d{2})/);
    if (!m) return 0;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function secondsToHMS(totalSeconds) {
    const abs = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    const s = abs % 60;
    return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  }
})();
