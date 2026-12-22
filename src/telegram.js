// Telegram WebApp glue. Safely no-ops in a regular browser.

export function initTelegram(handlers) {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg || !tg.initData || tg.platform === 'unknown') {
    return {
      available: false,
      showBack() {},
      haptic() {},
      expand() {},
      bindBack() {},
      share() {
        return false;
      },
    };
  }

  try {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    if (tg.setHeaderColor) tg.setHeaderColor('#05070f');
    if (tg.setBackgroundColor) tg.setBackgroundColor('#05070f');
  } catch (e) {}

  const onBack = () => handlers.onBack();
  try {
    tg.BackButton.onClick(onBack);
    tg.BackButton.hide();
  } catch (e) {}

  const onVis = () => {
    if (document.hidden) handlers.onPause();
    else handlers.onResume();
  };
  document.addEventListener('visibilitychange', onVis);

  try {
    tg.onEvent('deactivated', handlers.onPause);
    tg.onEvent('activated', handlers.onResume);
    tg.onEvent('viewportChanged', handlers.onViewport);
  } catch (e) {}

  window.addEventListener('pagehide', handlers.onPause);
  window.addEventListener('beforeunload', handlers.onPause);

  return {
    available: true,
    showBack(visible) {
      try {
        if (visible) tg.BackButton.show();
        else tg.BackButton.hide();
      } catch (e) {}
    },
    haptic(kind = 'light') {
      try {
        if (kind === 'boom') tg.HapticFeedback.impactOccurred('medium');
        else if (kind === 'select') tg.HapticFeedback.selectionChanged();
        else tg.HapticFeedback.impactOccurred('light');
      } catch (e) {}
    },
    expand() {
      try {
        tg.expand();
      } catch (e) {}
    },
    bindBack() {},
    share(url, text) {
      try {
        tg.openTelegramLink(
          'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text)
        );
        return true;
      } catch (e) {
        return false;
      }
    },
  };
}
