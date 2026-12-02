// Runs inside the isolated WKWebView. Uses the same fixture and parameters as run.mjs.
;(async () => {
  const errors = []
  window.addEventListener('error', (event) => errors.push(event.message))
  window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)))
  const params = await (await fetch('/benchmark-parameters.json')).json()
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const frame = () => new Promise(requestAnimationFrame)
  try {
    const deadline = Date.now() + 30000
    while (!window.benchmark || !document.querySelector('[data-post-id]')) {
      if (Date.now() > deadline) throw Error('Initial fixture did not load')
      await delay(50)
    }
    const b = window.benchmark
    const snap = async () => {
      await delay(params.idleMs)
      const ui = b.metrics()
      await fetch('/benchmark-sample', { method: 'POST', body: JSON.stringify(ui) })
      return ui
    }
    if (params.soakDurationMs) {
      // An occluded WKWebView can suspend requestAnimationFrame. Duration tests
      // measure retained resources, not foreground paint cadence.
      const selectBackground = async (id) => {
        b.select(id)
        const expected =
          id === 'task' ? '[data-message-id^="task-"]' : '[data-post-id^="' + id + '-"]'
        const limit = Date.now() + 60_000
        while (!document.querySelector('[data-active="' + id + '"] ' + expected)) {
          if (Date.now() > limit) throw Error('Native soak thread did not load: ' + id)
          await delay(50)
        }
        await delay(params.settleMs)
      }
      const initial = await snap()
      const started = Date.now()
      let lastWaveAt = started
      const soak = []
      for (let wave = 0; Date.now() - started < params.soakDurationMs; wave++) {
        for (let i = 0; i < params.threads; i++) await selectBackground('bot-' + i)
        await b.soakTask(wave)
        await selectBackground('task')
        const scroller = b.scroller()
        if (scroller) {
          scroller.scrollTop = scroller.scrollHeight / 2
          await delay(params.settleMs)
          scroller.scrollTop = scroller.scrollHeight
        }
        await selectBackground('bot-' + (params.threads - 1))
        const current = await snap()
        soak.push({ ...current, at: new Date().toISOString() })
        if (Date.now() - lastWaveAt > params.soakIntervalMs + 180000)
          throw Error('Native soak sampling gap exceeded; sleep or suspension invalidated the run')
        if (
          current.inactiveThreadQueries > params.soakMaxInactiveQueries ||
          current.nodes > params.soakMaxMountedDomNodes
        )
          throw Error('Native soak cache or DOM exceeded budget')
        if (errors.length) throw Error(errors.join('\n'))
        lastWaveAt = Date.now()
        const remaining = params.soakDurationMs - (Date.now() - started)
        if (remaining > 0) await delay(Math.min(remaining, params.soakIntervalMs))
      }
      await fetch('/benchmark-result', {
        method: 'POST',
        body: JSON.stringify({
          durationOnly: true,
          elapsedMs: Date.now() - started,
          snapshots: { initial },
          soak,
          errors,
        }),
      })
      return
    }
    const select = async (id) => {
      const start = performance.now()
      b.select(id)
      const expected =
        id === 'task' ? '[data-message-id^="task-"]' : '[data-post-id^="' + id + '-"]'
      while (!document.querySelector('[data-active="' + id + '"] ' + expected)) {
        await frame()
        if (performance.now() - start > 15000) throw Error('Thread did not load: ' + id)
      }
      await frame()
      await frame()
      const ms = performance.now() - start
      await delay(params.settleMs)
      return ms
    }
    const scroll = async () => {
      const el = b.scroller()
      if (!el) throw Error('No transcript scroller')
      const span = Math.max(0, el.scrollHeight - el.clientHeight)
      const frames = []
      let prev = performance.now()
      for (let i = 0; i < params.scrollFrames; i++) {
        el.scrollTop = span * (1 - i / (params.scrollFrames - 1))
        await frame()
        let now = performance.now()
        frames.push(now - prev)
        prev = now
      }
      return { frames, scrollRange: span }
    }
    const snapshots = { initial: await snap() },
      cold = [],
      warm = []
    cold.push(await select('bot-1'))
    for (let i = 0; i < params.roundTrips; i++) {
      warm.push(await select('bot-0'))
      warm.push(await select('bot-1'))
    }
    snapshots.afterWarm = await snap()
    const botScroll = await scroll()
    const el = b.scroller()
    el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * 0.4)
    const anchor = el.scrollTop
    await delay(params.settleMs)
    const anchorView = () => {
      const el = b.scroller(),
        top = el.getBoundingClientRect().top
      const row = [...el.querySelectorAll('[data-post-id]')].find((r) => {
        const box = r.getBoundingClientRect()
        return box.bottom > top && box.top < top + el.clientHeight
      })
      return {
        id: row?.dataset.postId ?? null,
        offset: row ? row.getBoundingClientRect().top - top : null,
      }
    }
    const savedView = anchorView()
    await select('bot-0')
    await select('bot-1')
    await delay(300)
    const restoredView = anchorView()
    const restoredAnchor = b.scroller().scrollTop
    for (let i = 2; i < params.threads; i++) cold.push(await select('bot-' + i))
    snapshots.afterDistinct = await snap()
    const taskOpenMs = await select('task')
    snapshots.taskLoaded = await snap()
    const taskScroll = await scroll()
    const streamTimes = []
    for (let i = 0; i < params.streamUpdates; i++) {
      const start = performance.now()
      b.stream()
      await frame()
      await frame()
      streamTimes.push(performance.now() - start)
    }
    await select('bot-' + (params.threads - 1))
    snapshots.afterTask = await snap()
    const soak = []
    for (let wave = 0; wave < (params.soakWaves ?? 0); wave++) {
      for (let i = 0; i < params.threads; i++) await select('bot-' + i)
      await select('task')
      await select('bot-' + (params.threads - 1))
      soak.push({ ...(await snap()), at: new Date().toISOString() })
    }
    await fetch('/benchmark-result', {
      method: 'POST',
      body: JSON.stringify({
        soak,
        cold,
        warm,
        botScroll,
        taskScroll,
        taskOpenMs,
        streamTimes,
        anchor: {
          saved: anchor,
          restored: restoredAnchor,
          errorPx: Math.abs(anchor - restoredAnchor),
          savedView,
          restoredView,
        },
        snapshots,
        errors,
        userAgent: navigator.userAgent,
      }),
    })
  } catch (error) {
    await fetch('/benchmark-result', {
      method: 'POST',
      body: JSON.stringify({ error: String(error) }),
    })
  }
})()
