// Ngertiin bookends. All coordinates use a 960 × 540 stage with a 32 × 29 Bao symbol.
export function signature(end) {
  const part = (name, art) => '<g data-k="' + name + '">' + art + '</g>'
  const dot = (x, y, d) =>
    '<rect x="' +
    (x - d / 2) +
    '" y="' +
    (y - d / 2) +
    '" width="' +
    d +
    '" height="' +
    d +
    '" fill="#ff651c"/>'
  const cross = (x, y) =>
    '<path fill="#ff651c" d="M' + x + ' ' + y + 'h6v8h8v6h-8v8h-6v-8h-8v-6h8z"/>'
  const mark = part(
    'bao',
    '<use href="#Bao" x="177" y="' +
      (end ? 164 : 180) +
      '" width="172" height="172" shape-rendering="crispEdges"/>',
  )
  const name = part(
    'word',
    '<text x="352" y="' +
      (end ? 294 : 310) +
      '" font-size="115" font-weight="760" letter-spacing="-7.5" fill="#151515">Ngertiin</text>',
  )
  return (
    part('pixel', dot(473, 268, 46)) +
    part(
      'shadow',
      '<ellipse cx="263" cy="' + (end ? 334 : 350) + '" rx="62" ry="5" fill="#e6e6e6"/>',
    ) +
    mark +
    name +
    part('spark', cross(289, 171) + dot(318, 148, 9) + dot(327, 193, 6)) +
    (end
      ? part(
          'tag',
          '<text x="480" y="379" text-anchor="middle" font-size="35" fill="#464646" font-weight="530" letter-spacing="-1.4">Your AI team. One step ahead.</text>',
        )
      : part('exit', dot(833, 237, 16)))
  )
}
