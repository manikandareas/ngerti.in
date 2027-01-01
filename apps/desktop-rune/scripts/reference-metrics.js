// Fixture bundle only. Collect durations without reading composer contents.
;(() => {
  if (location.hostname !== '127.0.0.1') return
  const samples = { mode: [], tab: [], input: [], frame: [], diff: [] }
  const painted = (done) => {
    if (document.hidden) return
    requestAnimationFrame(() => requestAnimationFrame(() => !document.hidden && done()))
  }
  const mode = 'button[aria-pressed]'
  const editor = '.atlas-composer[role="textbox"]'
  let mounted, usable
  const ready = new MutationObserver(() => {
    if (document.querySelector(editor)?.isContentEditable && document.querySelector(mode)) {
      ready.disconnect()
      mounted = Math.round(performance.timeOrigin + performance.now())
      painted(() => {
        usable = Math.round(performance.now())
      })
    }
  })
  ready.observe(document.documentElement, { childList: true, subtree: true })
  const opened = (label) =>
    Array.from(document.querySelectorAll(mode)).some(
      (tab) => tab.matches('[aria-pressed="true"]') && tab.textContent.trim() === label,
    )
  const bulk = 'button[title="bulk-review.txt"],button[aria-label*="bulk-review.txt"]'
  window.addEventListener(
    'click',
    (e) => {
      const button = e.target.closest('button, [role="tab"]')
      if (!button || document.hidden) return
      const start = performance.now()
      if (button.matches('[role="tab"][aria-selected="false"]')) {
        painted(() => {
          if (button.isConnected && button.matches('[aria-selected="true"]'))
            samples.tab.push(performance.now() - start)
        })
        return
      }
      if (button.matches('[aria-label="Refresh changes"]') && !document.querySelector(bulk)) {
        const loaded = new MutationObserver(() => {
          if (!document.querySelector(bulk)) return
          loaded.disconnect()
          painted(() => samples.diff.push(performance.now() - start))
        })
        loaded.observe(document.body, { childList: true, subtree: true })
        setTimeout(() => loaded.disconnect(), 10000)
        return
      }
      if (!button.matches(mode)) return
      const label = button.textContent.trim()
      if (!/^(Flow|Code)$/.test(label) || opened(label)) return
      painted(() => {
        if (opened(label)) samples.mode.push(performance.now() - start)
      })
    },
    true,
  )
  window.addEventListener(
    'beforeinput',
    (e) => {
      if (!e.target.closest(editor)) return
      const start = performance.now()
      painted(() => samples.input.push(performance.now() - start))
    },
    true,
  )
  let scrollEnd = 0,
    previous = 0
  const frame = (time) => {
    if (previous && !document.hidden) samples.frame.push(time - previous)
    if (time < scrollEnd && !document.hidden) {
      previous = time
      requestAnimationFrame(frame)
    } else {
      previous = 0
      scrollEnd = 0
    }
  }
  window.addEventListener(
    'scroll',
    () => {
      if (!scrollEnd) requestAnimationFrame(frame)
      scrollEnd = performance.now() + 100
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted || !e.ctrlKey || !e.shiftKey || e.code !== 'KeyM') return
      e.preventDefault()
      const old = document.getElementById('fixture-metrics')
      if (old) {
        old.remove()
        return
      }
      const summary = Object.entries(samples).map(([name, values]) => {
        const sorted = values.splice(0).sort((a, b) => a - b)
        const percentile = (fraction) =>
          sorted[Math.ceil(fraction * sorted.length) - 1]?.toFixed(1) ?? '-'
        return name + ' n=' + sorted.length + ' p50=' + percentile(0.5) + ' p95=' + percentile(0.95)
      })
      const panel = document.createElement('output')
      panel.id = 'fixture-metrics'
      panel.style.cssText =
        'position:fixed;left:16px;bottom:16px;padding:12px;background:#151515;color:#eee;font:13px monospace;z-index:2147483647;pointer-events:none'
      panel.textContent = [
        'Reference ms',
        document.visibilityState,
        'composer DOM epoch ' + (mounted ?? '-'),
        'composer ' + (usable ?? '-'),
        'paint epoch ' + (usable == null ? '-' : Math.round(performance.timeOrigin + usable)),
        ...summary,
      ].join(' · ')
      document.body.append(panel)
    },
    true,
  )
})()
