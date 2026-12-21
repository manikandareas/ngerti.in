// The same 16px grid and stepped silhouettes as the New Task starters.
const icons = {
  attach: (
    <>
      <path fill="#985727" d="M0 3h6v1h2v1h7v10H0z" />
      <path fill="#ffbd4d" d="M1 4h4v1h2v1h7v8H1z" />
      <path fill="#446c96" d="M5 1h7v1h1v1h1v1h1v8H5z" />
      <path fill="#e8f6ff" d="M6 2h5v3h3v6H6z" />
      <path fill="#78abd8" d="M7 4h3v1H7zM7 6h6v1H7z" />
      <path fill="#ab6528" d="M2 8h14v4h-1v3H0v-3h1v-2h1z" />
      <path fill="#ffd269" d="M3 9h12v2h-1v3H1v-2h1v-2h1z" />
      <path fill="#fff0a9" d="M3 9h12v1H3z" />
    </>
  ),
  files: (
    <>
      <path fill="#366298" d="M1 3h2V1h8v1h1v1h1v1h1v10h-2v2H1z" />
      <path fill="#72b2ed" d="M2 4h1v10h8v1H2z" />
      <path fill="#e6f6ff" d="M4 2h6v4h3v7H4z" />
      <path fill="#5f99d5" d="M5 4h4v1H5zM5 7h7v1H5zM5 10h5v1H5z" />
    </>
  ),
  folder: (
    <>
      <path fill="#9e5c26" d="M0 2h6v1h2v1h8v10H0z" />
      <path fill="#f39838" d="M1 3h4v1h2v1h8v8H1z" />
      <path fill="#ffcb55" d="M1 7h14v6H1z" />
      <path fill="#fff0a1" d="M1 6h14v1H1z" />
    </>
  ),
  command: (
    <>
      <path fill="#244766" d="M1 1h14v1h1v12h-1v1H1v-1H0V2h1z" />
      <path fill="#41bcf5" d="M1 2h14v12H1z" />
      <path fill="#0a648e" d="M2 5h12v8H2z" />
      <path
        fill="#e4fbff"
        d="M2 3h2v1H2zM5 3h2v1H5zM3 6h2v1h1v1h1v2H6v1H5v1H3v-1h1v-1h1V8H4V7H3zM8 11h5v1H8z"
      />
    </>
  ),
  mention: (
    <>
      <path fill="#64409b" d="M2 1h12v1h1v1h1v8h-1v1h-1v1H8v1H6v1H4v1H3v-3H2v-1H1v-1H0V3h1V2h1z" />
      <path fill="#ad84f9" d="M2 2h12v1h1v8h-1v1H7v1H5v1H4v-2H2v-1H1V3h1z" />
      <path fill="#fff4ff" d="M7 3h3v1h1v2h-1v1H7V6H6V4h1zM6 8h5v1h1v2H5V9h1z" />
    </>
  ),
  skill: (
    <>
      <path fill="#996323" d="M5 1h2v3h1v2h2v1h2v2h-2v1H8v2H7v3H5v-3H4v-2H2V9H0V7h2V6h2V4h1z" />
      <path fill="#ffce50" d="M5 4h2v2h1v1h2v2H8v1H7v2H5v-2H4V9H2V7h2V6h1z" />
      <path fill="#fff7c2" d="M5 7h2v2H5z" />
      <path fill="#ed9642" d="M12 0h1v2h2v1h-2v2h-1V3h-2V2h2zM13 10h1v2h2v1h-2v2h-1v-2h-2v-1h2z" />
    </>
  ),
  draft: (
    <>
      <path fill="#34675d" d="M1 1h12v1h1v1h1v12H1z" />
      <path fill="#65d2af" d="M2 2h10v1h1v1h1v10H2z" />
      <path fill="#29574e" d="M4 2h8v5H4zM4 9h8v5H4z" />
      <path fill="#e4fff8" d="M9 2h2v4H9zM5 10h6v4H5z" />
    </>
  ),
  back: (
    <path fill="currentColor" d="M6 2h2v2H6v2H4v1h11v2H4v1h2v2h2v2H6v-2H4v-2H2V9H1V7h1V6h2V4h2z" />
  ),
}

export function ComposerMenuIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" shapeRendering="crispEdges">
      {icons[name]}
    </svg>
  )
}
