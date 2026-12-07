import { cjk } from '@streamdown/cjk'
import { createCodePlugin } from '@streamdown/code'
import { mermaid } from '@streamdown/mermaid'

const code = createCodePlugin({ themes: ['github-light', 'night-owl'] })
// cjk: ends an autolink at CJK punctuation. Without it `https://…/ec2，然後`
// swallows the rest of the sentence into the href.
const plain = {
  plugins: { code, cjk },
  controls: { code: { copy: true, download: false }, table: false, mermaid: false },
}

/** Streamdown's plugins and controls; `diagrams` turns ```mermaid fences into diagrams. */
export function streamdownSetup(diagrams: boolean, dark: boolean) {
  if (!diagrams) return plain

  return {
    plugins: { ...plain.plugins, mermaid },
    controls: {
      ...plain.controls,
      mermaid: { fullscreen: true, copy: false, download: false, panZoom: false },
    },
    mermaid: { config: { theme: dark ? ('dark' as const) : ('neutral' as const) } },
  }
}
