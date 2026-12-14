# Selectsys Attendance Companion

A production-quality Chrome Extension (Manifest V3) that gives you a live,
glassmorphic dashboard for your **Selectsys greytHR ESS Portal** attendance —
right from your toolbar. No login page, no passwords stored: it simply uses
your existing greytHR browser session.

---

## ✨ Features

- **Live worked-hours timer** — ticks every second locally; only re-fetches
  the API once a minute.
- **Remaining hours & expected logout time**, calculated automatically.
- **Today's swipe history** with search/filter.
- **Weekly & Monthly summaries** — averages, penalty days, exception days,
  late arrivals, early logouts, mini bar chart.
- **CSV export** — today's attendance and monthly breakdown.
- **Copy summary** to clipboard.
- **Toolbar badge** showing remaining time (e.g. `45m`) or `DONE`.
- **One-time desktop notification** when your target hours are reached.
- **Dark mode** (auto / dark / light) + high-contrast accessibility mode.
- **Floating widget** injected into the greytHR page itself.
- **Offline indicator**, retry logic, and graceful error handling
  (401 / 403 / 500 / network failure / expired session).
- **Keyboard shortcut**: `Ctrl+Shift+G` (`Cmd+Shift+G` on Mac) to force-refresh.
- Options page to configure target hours, notifications, auto-refresh,
  badge, and theme — synced via `chrome.storage.sync`.

---

## 📦 Project Structure

```
selectsys-attendance-companion/
├── manifest.json         # MV3 manifest
├── popup.html/.css/.js   # Toolbar popup UI
├── options.html/.js      # Settings page
├── background.js         # Service worker (fetch cycle, alarms, badge, notifications)
├── content.js             # Injected floating widget on the greytHR page
├── api.js                 # All network calls to greytHR (cookie-based)
├── storage.js              # chrome.storage wrapper (sync + local)
├── timer.js                 # Pure calculation logic + live timer engine
├── badge.js                  # Toolbar badge management
├── notifications.js           # Desktop notification logic (de-duplicated)
├── utils.js                    # Shared helper functions
├── constants.js                 # Shared configuration/constants
├── icons/                        # 16/32/48/128 px icons
├── LICENSE
└── README.md
```

---

## 🚀 Installation (Load Unpacked)

1. Download / clone this folder (`selectsys-attendance-companion/`).
2. Open Chrome and go to `chrome://extensions`.
3. Toggle **Developer mode** (top-right).
4. Click **Load unpacked**.
5. Select the `selectsys-attendance-companion` folder.
6. Pin the extension to your toolbar for quick access.
7. Make sure you're logged into
   `https://selectsysindia.greythr.com` in the same browser profile —
   the extension will pick up your session automatically.

---

## 🔐 Permissions Explained

| Permission | Why it's needed |
|---|---|
| `storage` | Save settings (target hours, theme, etc.) and cache today's attendance snapshot locally. |
| `notifications` | Show the "target hours completed" desktop alert. |
| `alarms` | Reliable auto-refresh every minute even if the popup is closed (service workers can't rely on `setInterval`). |
| `activeTab` / `scripting` | Support for the floating widget and future page-aware features. |
| Host permission: `https://selectsysindia.greythr.com/*` | The **only** domain the extension can talk to. It calls greytHR's own REST APIs using your existing session cookies — no other site is contacted. |

The extension **never** requests, stores, or transmits your greytHR
password. It never talks to any server other than
`selectsysindia.greythr.com`. There is no backend, no analytics, no
third-party service of any kind.

---

## 🛠 How It Works

1. `background.js` resolves your **employee ID** dynamically via the
   "current employee" endpoint (never hardcoded).
2. It fetches `GET /latte/v3/attendance/info/{employeeId}/day?attendanceDate=YYYY-MM-DD`
   for today's attendance, plus swipe history.
3. The popup/floating widget compute a **live** "actual hours worked" by
   adding elapsed time since the last fetch (if you're currently punched
   in) — ticking every second without hammering the API.
4. Every 60 seconds (configurable), `chrome.alarms` triggers a fresh
   background fetch, updating the cache, badge, and (once) the
   completion notification.

---

## 🧯 Troubleshooting

**"Please login to greytHR" keeps showing even though I'm logged in.**
Make sure you're logged into greytHR in the *same Chrome profile* the
extension is installed in. Try refreshing the greytHR tab, then click
**Refresh** in the popup.

**"We haven't detected your employee ID yet."**
greytHR doesn't expose a standalone "who am I" endpoint, so the extension
detects your employee ID automatically by observing the Attendance Info
page's own network requests the first time you visit it after installing.
Open `Attendance Info` in greytHR once, then click **Retry** in the popup
(or use the button provided on that error screen). After the first
detection, it's cached and this won't happen again.

**Badge/timer looks stuck or stale.**
Click **Refresh**, or use `Ctrl+Shift+G`. If it persists, open
`chrome://extensions`, find the extension, and click the "service worker"
link to inspect console logs.

**Numbers don't match the portal exactly.**
The "live" worked-hours figure is calculated locally between API refreshes
(every 60s) — it may be a few seconds ahead of what the portal shows at
the exact same instant. It reconciles on every refresh.

**Weekly/Monthly summary looks empty.**
Some greytHR tenants don't expose a bulk date-range API; the extension
falls back to fetching day-by-day (bounded to the visible period), which
may take a moment on first load.

**I get a 401/403 error repeatedly.**
Your session has likely expired. Click **Open greytHR**, log in again,
then return and click **Refresh**.

---

## ⚠️ Known Issues

- The "Pin popup" feature opens the popup in a separate small window,
  since Chrome extension popups cannot be forced to stay open by API —
  this is a Chrome platform limitation, not a bug in this extension.
- Leave balance and holiday counter widgets only populate if your greytHR
  tenant exposes those specific endpoints; otherwise they show `—`.
- The floating widget on the greytHR page is dismissible per-tab-session
  only (it reappears on a fresh page load in a new tab).

---

## 🔭 Future Improvements

- Calendar heatmap view for monthly attendance patterns.
- Time-prediction ("you'll likely log out around 6:45 PM based on your
  last 30 days") using historical averages.
- Multi-language support.
- Configurable working-day definition (for teams with non-standard shifts).

---

## 🔒 Security & Privacy

- No backend server, no database, no analytics, no third-party requests.
- No credentials are ever requested, stored, or transmitted.
- All data stays in your browser's local/sync storage
  (`chrome.storage`), scoped to this extension only.
- Uninstalling the extension removes all locally stored data.

---

## 📄 License

MIT — see [LICENSE](./LICENSE).
