import {
  avatar,
  brand,
  chevron,
  cursor,
  line,
  mic,
  plus,
  send,
  split,
} from '../../components/ui.mjs'

export function opening(art) {
  return `<div class="intro">
    ${brand}
    <h1>${line('Set a goal')}${line('tonight.' + art.moon)}</h1>
  </div>
  <div class="window">
    <div class="world">
      <div class="sky sunrise"></div><div class="sky nightfall"></div>
      ${art.sky}${art.desk}
    </div>
    ${art.clock}
  <i class="meteor"></i>
  </div>`
}
export const composer = `<div class="veil"></div>
  <div class="compose-origin"><div class="composer">
    <div class="recipient">${avatar('Milo')} Milo</div>
    <div class="bubble">
      <div class="prompt"><div>${split('Check the 9 AM launch list.')}</div><div>${split('Hold the invite for review.')}</div><i></i></div>
      <div class="controls">${plus}<div>Model settings ${chevron}</div>${mic}<b>${send}</b></div>
    </div>
    ${cursor}
  </div></div>`
