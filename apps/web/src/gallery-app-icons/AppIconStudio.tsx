import { useIconStudio } from './useIconStudio.ts'
import { IconGallery } from './IconGallery'
import { IconPreviews } from './IconPreviews'
import { IconControls } from './IconControls'

export function AppIconStudio() {
  const studio = useIconStudio()
  const { studioTheme, setStudioTheme, liveFavicon, setLiveFavicon } = studio

  return (
    <main className="ai-page">
      <header className="ai-header">
        <div className="ai-header-copy">
          <h1>Ngertiin App Icon &amp; Favicon Studio</h1>
          <p>
            Prototype desktop app icons, macOS dock tiles, and browser favicons using the live
            pixel-avatar engine. Pick a curated concept or mix your own mascot below.
          </p>
        </div>
        <div className="ai-header-actions">
          <button
            type="button"
            className="ai-btn"
            aria-pressed={liveFavicon}
            onClick={() => setLiveFavicon((v) => !v)}
          >
            {liveFavicon ? '● Live Tab Favicon On' : '○ Live Tab Favicon Off'}
          </button>
          <button
            type="button"
            className="ai-btn"
            onClick={() => setStudioTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {studioTheme === 'dark' ? '☀ Light Studio' : '☾ Dark Studio'}
          </button>
        </div>
      </header>

      <IconGallery studio={studio} />

      {/* Main Studio Workbench */}
      <section className="ai-workbench" aria-label="Icon Studio Workbench">
        <IconPreviews studio={studio} />

        <IconControls studio={studio} />
      </section>
    </main>
  )
}
