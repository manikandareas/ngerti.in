// Diffs and editors share one highlighter. The desktop gateway forbids
// WebAssembly, and a failed highlighter load also disables file editing.
export const codeHighlighter: 'shiki-js' | 'highlights' =
  'ngertiinDesktop' in globalThis ? 'shiki-js' : 'highlights'
