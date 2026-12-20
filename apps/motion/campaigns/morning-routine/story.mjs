import { avatar, cursor, icon, line, split } from '../../components/ui.mjs'
const people = [
  ['Pip', 'Data analyst'],
  ['Milo', 'Chief of Staff'],
  ['Nori', 'Writer'],
]
const peopleStrip = people
  .map(
    ([name, role]) => `<div class="person ${name}">
  <div class="ground"></div>${avatar(name)}<b>${name}</b><span>${role}</span>
</div>`,
  )
  .join('')
const reel = (ticks) =>
  `<span class="reel"><span>${ticks
    .split('')
    .map((d) => '<b>' + d + '</b>')
    .join('')}</span></span>`
const agent = (name, first, last) => `<div class="agent">
  <div class="float">${avatar(name)}</div><h2>${line(first)}${line(last)}</h2>
</div>`
const envelope = icon(
  'M5 4.5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM3.5 6l7.3 6a2 2 0 0 0 2.4 0l7.3-6',
)
export const sun = `<svg class="daylight" viewBox="0 0 32 32" shape-rendering="crispEdges">
  <g fill="#ffac32"><path d="M14 0h4v5h-4zM14 27h4v5h-4zM0 14h5v4H0zm27 0h5v4h-5z"/>
  <path id="ray" d="M4 4h4v2h2v4H6V8H4z"/><use href="#ray" transform="rotate(90 16 16)"/><use href="#ray" transform="rotate(180 16 16)"/><use href="#ray" transform="rotate(270 16 16)"/>
  <path d="M12 7h8v2h3v3h2v8h-2v3h-3v2h-8v-2H9v-3H7v-8h2V9h3z"/></g>
  <path fill="#ffda76" d="M12 7h7v2h3v3h1v6h-2v3h-3v1h-7v-2H9v-3H7v-5h2V9h3z"/>
</svg>`

export const team = `<div class="team shot">
  <h2>${line('Your AI team gets to work.')}</h2>
  <div class="people">
    <svg class="tracks" viewBox="0 0 1200 200" fill="none" stroke-linecap="round">
      <path d="M404 142Q300 29 196 142 M796 142Q900 29 1004 142" stroke="#d7d2cd" stroke-width="7" stroke-dasharray="1 23"/>
      <circle cx="404" cy="142" r="12" fill="#f89b4a"/><circle cx="796" cy="142" r="12" fill="#f89b4a"/>
    </svg>
    ${peopleStrip}
  </div>
</div>`

export const daylight = `<div class="morning-title">${line('While you sleep.')}</div><div class="iris"></div>`

export const decision = `<div class="step decision">
    ${agent('Milo', 'You decide', 'when to send.')}
    <div class="panel review">
      <img src="morning.png" alt="Milo reports the updated contact list. Review email and Approve &amp; send actions are available.">
      <div class="focus"></div>
      ${cursor}
    </div>
  </div>`

export const results = `<div class="work shot">
  <div class="step data">
    ${agent('Pip', 'Pip checks', 'the list.')}
    <div class="panel list">
      <div class="source">Launch waitlist</div>
      <div class="digits">1,2${reel('45676')}${reel('01234567890129')}</div>
      <div class="row additions"><span>New signups</span><b>+32</b></div>
      <div class="row removals"><span>Duplicates</span><b>−3</b></div>
    </div>
  </div>
  <div class="step writing">
    ${agent('Nori', 'Nori drafts', 'the invite.')}
    <div class="panel mail">
      <div class="source">${envelope} Launch email <span>Draft</span></div>
      <div class="to"><span>To</span> 1,269 contacts</div>
      <div class="subject">You’re in! Welcome to Studio North</div>
      <div class="letter">${split('Your workspace is ready. Pick a template to start your first project.')}</div>
      <div class="signature">The Studio North team</div>
    </div>
  </div>
  ${decision}
</div>`
