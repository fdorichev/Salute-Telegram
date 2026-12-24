// Telegram WebApp glue. Safely no-ops in a regular browser.
// Keep these in sync with --bg / --bg-bar in style.css and theme-color.
const THEME = {
  background: '#05070f',
  header: '#05070f',
  bottomBar: '#05070f',
};

export function initTelegram(handlers) {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg || !tg.initData || tg.platform === 'unknown') {
    return {
      available: false,
      showBack() {},
      haptic() {},
      expand() {},
      bindBack() {},
    };
  }

  try {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    if (tg.setHeaderColor) tg.setHeaderColor(THEME.header);
    if (tg.setBackgroundColor) tg.setBackgroundColor(THEME.background);
    if (tg.setBottomBarColor) tg.setBottomBarColor(THEME.bottomBar);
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
  };
}
