// Runs before the app bundle: applies an explicit light/dark choice so the page never flashes the
// wrong theme. "system" (the default) needs nothing here: CSS follows prefers-color-scheme.
(function () {
  try {
    var theme = localStorage.getItem('marquee.theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  } catch (_error) {
    // Storage blocked (privacy mode): fall back to the system theme.
  }
})();
