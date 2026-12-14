/**
 * notifications.js
 * -----------------------------------------------------------------------
 * Wraps chrome.notifications with de-duplication logic so the user gets
 * exactly ONE "8 hours completed" notification per day, regardless of
 * how many times the background alarm fires afterwards.
 * -----------------------------------------------------------------------
 */

const SACNotifications = (() => {
  const NOTIFICATION_ID = 'sac-target-complete';

  /**
   * Fire the "target hours completed" notification, but only once per
   * calendar day (tracked via SACStorage.getNotifiedToday/setNotifiedToday).
   */
  async function notifyTargetCompleteOnce(settings, targetHours) {
    if (!settings?.notificationsEnabled) return;

    const alreadyNotified = await self.SACStorage.getNotifiedToday();
    if (alreadyNotified) return;

    await self.SACStorage.setNotifiedToday(true);

    try {
      chrome.notifications.create(NOTIFICATION_ID, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: `${targetHours} Hours Completed`,
        message: 'You may logout now.',
        priority: 2,
        silent: false
      });
    } catch (err) {
      console.warn('[SACNotifications] failed to create notification:', err);
    }
  }

  /** Generic toast-style desktop notification for errors etc. (rate-limit friendly). */
  function notifyGeneric(id, title, message) {
    try {
      chrome.notifications.create(id, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title,
        message,
        priority: 1
      });
    } catch (err) {
      console.warn('[SACNotifications] failed to create notification:', err);
    }
  }

  return { notifyTargetCompleteOnce, notifyGeneric, NOTIFICATION_ID };
})();

if (typeof self !== 'undefined') {
  self.SACNotifications = SACNotifications;
}
