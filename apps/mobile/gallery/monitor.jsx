import { useEffect } from 'react'
export default function Monitor({ onReady, onSize }) {
  useEffect(() => {
    onSize(...(onReady ? [1280, 800] : [48, 24]))
    onReady?.()
  }, [])
  return (
    <pre style={{ background: '#1d2028', color: '#c4f6c5', padding: 16, flex: 1, margin: 0 }}>
      {onReady
        ? 'Studio • MacBook Pro'
        : '~/studio/web  feature/summary\n$ bun run check\n✓ All checks passed\n$ ▌'}
    </pre>
  )
}
