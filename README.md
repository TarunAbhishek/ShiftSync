# ShiftSync

**A Chrome attendance companion for the Selectsys GreytHR ESS portal.**

ShiftSync brings key attendance information into a compact browser dashboard. It uses the GreytHR session already active in the user's Chrome profile to retrieve attendance data, calculate live work duration, and make daily attendance easier to monitor.

> **Compatibility:** This version is configured for `https://selectsysindia.greythr.com/`. It is not a tenant-independent GreytHR extension. Other GreytHR organizations use different portal domains and may expose different API behavior.

## Features

### Daily attendance
- View attendance status, first clock-in, and last clock-out.
- Review total work hours, actual work hours, break hours, shortfall, and excess hours when returned by the portal.
- View individual IN/OUT swipe records.
- See the current working state when the latest swipe indicates that the employee is punched in.

### Live work tracking
- Update the worked-time display locally every second while punched in.
- Configure a daily target of 7, 8, 9, or 10 hours.
- Calculate remaining time and an estimated logout time.
- Show remaining time or `DONE` on the Chrome toolbar badge.
- Receive a desktop notification when the configured target is reached (once per day).

### Attendance insights and export
- View weekly and monthly attendance summaries.
- Review aggregate metrics such as average work duration, counted days, penalty days, exception days, late arrivals, and early logouts where the source data supports them.
- Export today's attendance and monthly attendance data as CSV.
- Copy an attendance summary to the clipboard.

### Browser experience
- Open the attendance dashboard from the Chrome toolbar.
- View a dismissible floating worked-time widget on the GreytHR portal.
- Choose Auto, Dark, or Light appearance.
- Enable high-contrast mode.
- Enable or disable automatic refresh, notifications, and the toolbar badge.
- Use `Ctrl+Shift+G` (Windows/Linux) or `Command+Shift+G` (macOS) to refresh attendance.

## How it works

1. The user signs in to the configured GreytHR ESS portal in Chrome.
2. The extension's background service worker observes matching GreytHR attendance-info request URLs and extracts the employee ID from the URL. It stores that ID in extension-local storage.
3. The extension requests the attendance-day and swipe data for the current date from the configured GreytHR portal, using the browser's existing session cookies.
4. The background service worker stores a local snapshot and updates the toolbar badge and notification state.
5. The popup and floating widget use the retrieved snapshot to display attendance information. The popup recalculates the live duration locally between periodic data refreshes.

The extension does not provide a separate GreytHR login form. A valid GreytHR session in the same Chrome profile is required.

## Installation (Load unpacked)

1. Download or clone this repository.
2. Open `chrome://extensions` in Google Chrome.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Select the `v1` directory (the directory containing `manifest.json`).
6. Sign in to the configured GreytHR portal in the same Chrome profile.
7. Open the portal's Attendance Info page at least once so the extension can observe an attendance request and discover the employee ID.
8. Open ShiftSync from the Chrome toolbar.

Pin ShiftSync to the toolbar for easier access.

## Configuration

Open the extension's options page to configure:

| Setting | Purpose |
|---|---|
| Target hours | Daily work target used for remaining-time and expected-logout calculations. |
| Notifications | Enable or disable the target-completed desktop notification. |
| Auto Refresh | Enable or disable periodic attendance refresh. |
| Toolbar Badge | Show remaining time or `DONE` on the extension icon. |
| Theme | Follow the system theme or force Dark/Light mode. |
| High Contrast | Increase text/background contrast. |

Settings are stored with `chrome.storage.sync`. Attendance snapshots and transient cache data are stored with `chrome.storage.local`.

## Permissions

The current `manifest.json` declares these permissions:

| Permission | Declared purpose / behavior |
|---|---|
| `storage` | Store extension settings and cached attendance data. |
| `notifications` | Display a target-hours-completed notification. |
| `alarms` | Schedule background refresh and daily rollover checks. |
| `webRequest` | Observe matching GreytHR attendance request URLs to discover the employee ID. |
| `activeTab` | Declared in the manifest; no direct use was found in the reviewed source files. |
| `scripting` | Declared in the manifest; no direct use was found in the reviewed source files. |

The extension also declares host access to `https://selectsysindia.greythr.com/*`. This is the tenant-specific portal scope configured in this version.

**Before publishing:** review whether `activeTab` and `scripting` are still needed. They appear unused in the source included in this repository, so removing unnecessary permissions may reduce the permission footprint.

## Data and privacy

- The extension does not ask the user to enter a GreytHR password.
- API requests use `credentials: 'include'`, allowing Chrome to attach the existing portal session cookies.
- The employee ID, settings, and attendance snapshots are stored using Chrome extension storage.
- The source contains no separate application backend or analytics integration.
- Attendance data is sensitive employee information. Do not publish real attendance exports, screenshots containing employee details, browser profiles, cookies, or session data in the repository.

This description reflects the code in this repository. It is not a security certification or a guarantee about GreytHR's own handling of data.

## Project structure

```text
v1/
├── manifest.json       # Chrome Manifest V3 configuration
├── background.js       # Service worker, refresh cycle, summaries and messages
├── content.js          # Floating worked-time widget on the GreytHR portal
├── api.js              # GreytHR API request wrapper
├── badge.js            # Toolbar badge updates
├── constants.js        # Portal URL, endpoints, settings and message constants
├── notifications.js    # Target-completion notifications
├── options.html        # Settings page
├── options.js          # Settings-page behavior
├── popup.html          # Toolbar popup markup
├── popup.css           # Popup styling
├── popup.js            # Dashboard, swipe history, insights and exports
├── storage.js          # chrome.storage helpers and cache handling
├── timer.js            # Attendance calculations and live timer
├── utils.js            # Formatting, retry, CSV and utility functions
├── icons/              # Extension icons
├── LICENSE
└── README.md
```

## Troubleshooting

### ShiftSync cannot find the employee ID
Open the GreytHR Attendance Info page in the same Chrome profile and wait for its attendance data to load. The extension discovers the employee ID by observing the portal's own attendance request URL. Then reopen ShiftSync and refresh.

### Login required / 401 / 403
The GreytHR session may have expired. Sign in to the configured portal again in the same Chrome profile, then refresh ShiftSync.

### Attendance values look stale
Use the refresh action or `Ctrl+Shift+G` / `Command+Shift+G`. Automatic refresh must also be enabled in Settings.

### Data differs slightly from the portal
The live timer estimates elapsed time between API refreshes. It is reconciled when the next attendance snapshot is fetched. GreytHR's response format or tenant configuration may also affect the displayed values.

### Weekly or monthly insights are unavailable
The extension attempts to use the tenant's attendance-insights endpoint and has a day-by-day fallback. Some summary fields depend on the data returned by the GreytHR tenant.

## Known limitations

- This build is configured for one GreytHR tenant domain: `selectsysindia.greythr.com`.
- GreytHR API routes and response shapes are implementation details that may change without notice.
- Optional leave-balance and holiday endpoints may not be available for every tenant.
- The employee ID is not discovered until the portal makes a matching attendance-info request.
- The floating widget is dismissed for the current tab session; it may appear again in a later session.
- The popup's pin behavior opens a separate small window rather than keeping the native Chrome popup permanently open.

## License

See [LICENSE](./LICENSE).

---

ShiftSync is an independent companion extension and is not presented as an official GreytHR product. GreytHR is referenced solely to identify the portal this version works with.
