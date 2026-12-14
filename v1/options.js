/**
 * options.js
 * -----------------------------------------------------------------------
 * Controller for options.html. Reads/writes settings via chrome.storage.sync
 * (through SACStorage) and notifies background.js so alarms / badge state
 * react immediately to changes.
 * -----------------------------------------------------------------------
 */

const C = self.SAC_CONSTANTS;
const U = self.SACUtils;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  const settings = await self.SACStorage.getSettings();
  applyTheme(settings);
  populateForm(settings);

  document.getElementById('saveBtn').addEventListener('click', save);
  document.getElementById('clearDataBtn').addEventListener('click', clearData);

  // Live preview theme/contrast changes without requiring "Save".
  document.getElementById('theme').addEventListener('change', previewTheme);
  document.getElementById('highContrast').addEventListener('change', previewTheme);
}

function applyTheme(settings) {
  const root = document.documentElement;
  const useDark = settings.theme === 'dark' || (settings.theme === 'auto' && U.systemPrefersDark());
  root.classList.toggle('theme-dark', useDark);
  root.classList.toggle('high-contrast', !!settings.highContrast);
}

function previewTheme() {
  const theme = document.getElementById('theme').value;
  const highContrast = document.getElementById('highContrast').checked;
  applyTheme({ theme, highContrast });
}

function populateForm(settings) {
  document.getElementById('targetHours').value = String(settings.targetHours);
  document.getElementById('notificationsEnabled').checked = !!settings.notificationsEnabled;
  document.getElementById('autoRefreshEnabled').checked = !!settings.autoRefreshEnabled;
  document.getElementById('badgeEnabled').checked = !!settings.badgeEnabled;
  document.getElementById('theme').value = settings.theme;
  document.getElementById('highContrast').checked = !!settings.highContrast;
}

async function save() {
  const updated = {
    targetHours: parseInt(document.getElementById('targetHours').value, 10),
    notificationsEnabled: document.getElementById('notificationsEnabled').checked,
    autoRefreshEnabled: document.getElementById('autoRefreshEnabled').checked,
    badgeEnabled: document.getElementById('badgeEnabled').checked,
    theme: document.getElementById('theme').value,
    highContrast: document.getElementById('highContrast').checked
  };

  await self.SACStorage.saveSettings(updated);
  await chrome.runtime.sendMessage({ type: C.MESSAGE_TYPES.SETTINGS_UPDATED });

  const status = document.getElementById('saveStatus');
  status.classList.add('show');
  setTimeout(() => status.classList.remove('show'), 1800);
}

async function clearData() {
  await self.SACStorage.clearTransientData();
  const status = document.getElementById('saveStatus');
  status.textContent = 'Cache cleared ✓';
  status.classList.add('show');
  setTimeout(() => {
    status.classList.remove('show');
    status.textContent = 'Saved ✓';
  }, 1800);
}
