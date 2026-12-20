export const avatar = (name) =>
  `<svg class="avatar" viewBox="0 0 32 32" shape-rendering="crispEdges"><use href="#${name}"/></svg>`
export const brand = '<div class="brand"><i></i>Ngertiin</div>'
export const cursor = `<svg class="cursor" width="80" height="92" viewBox="0 0 40 46"><path d="M4 3L35 24 22 26 29 40 22 43 15 29 5 39Z" stroke-width="3.6" stroke-linejoin="round" stroke="white" fill="#171615"/></svg>`
export const icon = (path) =>
  `<svg viewBox="0 0 24 24" stroke-width="1.9" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
export const plus = icon('M5 12h14M12 5v14')
export const send = icon('M12 20V4m-7 7 7-7 7 7')
export const mic = icon('M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2m-7 9v3')
export const chevron = icon('M5 9l7 7 7-7')
export const split = (line) => Array.from(line, (c) => '<span>' + c + '</span>').join('')
export const line = (words) => `<div class="line"><div>${words}</div></div>`
