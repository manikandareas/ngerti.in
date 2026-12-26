import { useEffect } from 'react'
export default function Monitor({ onReady, onSize, theme }) {
  useEffect(() => {
    onSize(...(onReady ? [1280, 800] : [48, 24]))
    onReady?.()
  }, [])
  return (
    <pre
      style={{
        background: theme?.background ?? '#1d2028',
        color: theme?.foreground ?? '#c4f6c5',
        padding: onReady ? 36 : 14,
        fontSize: onReady ? 27 : 14,
        whiteSpace: 'pre-wrap',
        lineHeight: 1.5,
        flex: 1,
        margin: 0,
      }}
    >
      {onReady
        ? 'Studio • MacBook Pro\n────────────────────────────────────────────\n~/studio/web  feature/summary\n\n$ git diff --stat\n src/summary.tsx   |   3 ++−\n\n$ bun run check\n✓ All checks passed\n$ ▌'
        : '~/studio/web  feature/summary\n$ bun run check\n\n✓ TypeScript · 0 errors\n✓ Lint · 0 errors\n\nPASS  src/summary.test.tsx\n  ✓ renders total sales\n  ✓ shows the order count\n\nTests: 2 passed\n$ ▌'}
    </pre>
  )
}
