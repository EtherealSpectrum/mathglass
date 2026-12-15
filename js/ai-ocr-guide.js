(function () {
  try {
    var isAndroid = Boolean(
      window.MathGlassAndroid ||
      (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) ||
      location.protocol === 'capacitor:'
    );
    var backLink = document.getElementById('guide-back-link');
    if (backLink && (isAndroid || (!window.opener && history.length > 1))) {
      backLink.hidden = false;
      backLink.addEventListener('click', function (e) {
        e.preventDefault();
        if (history.length > 1) history.back();
        else location.replace('popup.html');
      });
    }
    if (isAndroid) {
      window.__handleAndroidBack = function () {
        if (history.length > 1) history.back();
        else location.replace('popup.html');
        return true;
      };
    }
  } catch (e) { }
})();
