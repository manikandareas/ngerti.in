;(function () {
  try {
    var stored = localStorage.getItem('atlas.theme')
    var pref = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
    var isLight =
      pref === 'light' ||
      (pref === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: light)').matches)
    if (isLight) document.documentElement.classList.add('light')
  } catch (_) {}
})()
