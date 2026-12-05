// Gallery stand-in for the sidebar's Browser tab: the production view needs Electron's <webview>,
// which a plain browser page does not have.
import { clsx } from 'clsx'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, Lock, RotateCw } from 'lucide-react'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'

const toolButton =
  'flex size-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main disabled:opacity-35 disabled:hover:bg-transparent'

function Toolbar({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line-control px-2">
      {children}
    </div>
  )
}

/* ---------- Browser ---------- */

const HOME = 'https://preview.studio-north.test/'
const PAGE = `<!doctype html><html><head><style>
body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#1d1d1f;background:#fbfaf8}
nav{display:flex;gap:16px;align-items:center;padding:14px 20px;border-bottom:1px solid #eee}
nav b{margin-right:auto} a{color:#5b6ee1;text-decoration:none}
.hero{padding:36px 20px;background:linear-gradient(135deg,#f3efe9,#e9ecfb)}
h1{font-size:26px;line-height:1.15;margin:0 0 8px} p{color:#555;margin:0 0 14px}
.btn{display:inline-block;background:#1d1d1f;color:#fff;padding:8px 14px;border-radius:8px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;padding:20px}
.card{background:#fff;border:1px solid #eee;border-radius:10px;padding:12px}
.card i{display:block;height:46px;border-radius:6px;margin-bottom:8px}
</style></head><body>
<nav><b>Studio North</b><a href="#work">Work</a><a href="#release">Release</a></nav>
<section class="hero"><h1>Release 4.2 is ready for review</h1>
<p>Responsive layout verified · design tokens updated · accessibility review in progress.</p>
<a class="btn" href="#release">See what changed</a></section>
<section class="grid" id="work">
<div class="card"><i style="background:#c7cdf6"></i>Navigation</div>
<div class="card"><i style="background:#f6dcc7"></i>Typography</div>
<div class="card"><i style="background:#c7f0dc"></i>Mobile layout</div>
</section>
<section id="release" style="padding:0 20px 30px"><h3>Release notes</h3>
<p>Draft approved. Mobile review is pending before publishing.</p></section>
</body></html>`

export function BrowserPane() {
  const [history, setHistory] = useState([HOME])
  const [at, setAt] = useState(0)
  const [address, setAddress] = useState(HOME)
  const [loading, setLoading] = useState(false)
  const [reloads, setReloads] = useState(0)
  const url = history[at]!
  const go = (next: number) => {
    setAt(next)
    setAddress(history[next]!)
  }
  const visit = (raw: string) => {
    const next = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`

    setHistory([...history.slice(0, at + 1), next])
    setAt(at + 1)
    setAddress(next)
    setLoading(true)
  }
  const secure = url.startsWith('https://')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar>
        <button
          type="button"
          aria-label="Back"
          className={toolButton}
          disabled={at === 0}
          onClick={() => go(at - 1)}
        >
          <ArrowLeft className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Forward"
          className={toolButton}
          disabled={at === history.length - 1}
          onClick={() => go(at + 1)}
        >
          <ArrowRight className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Reload"
          className={toolButton}
          onClick={() => {
            setLoading(true)
            setReloads((n) => n + 1)
          }}
        >
          <RotateCw className={clsx('size-3.5', loading && 'animate-spin')} />
        </button>
        <form
          className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-state-selected px-2"
          onSubmit={(event) => {
            event.preventDefault()
            visit(address.trim())
          }}
        >
          {secure ? (
            <Lock className="size-3 shrink-0 text-tertiary" />
          ) : (
            <Globe className="size-3 shrink-0 text-tertiary" />
          )}
          <input
            aria-label="Address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onFocus={(event) => event.target.select()}
            className="min-w-0 flex-1 bg-transparent text-[12px] text-main outline-none"
          />
        </form>
        <button
          type="button"
          aria-label="Open in browser"
          className={toolButton}
          onClick={() => toast.success('Gallery only', url)}
        >
          <ExternalLink className="size-3.5" />
        </button>
      </Toolbar>
      <div className="relative min-h-0 flex-1 bg-white">
        {loading && (
          <div className="absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse bg-[#5b9cf5]" />
        )}
        <iframe
          key={`${url}#${reloads}`}
          title="Browser"
          // The sample site is the home page; anything else loads for real, if the site allows framing.
          {...(url === HOME ? { srcDoc: PAGE } : { src: url })}
          sandbox="allow-scripts allow-same-origin allow-forms"
          onLoad={() => setLoading(false)}
          className="size-full border-0"
        />
      </div>
    </div>
  )
}
