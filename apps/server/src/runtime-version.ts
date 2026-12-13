if (typeof Bun.Image !== 'function') {
  throw new TypeError(`Ngertiin requires Bun.Image. Use Bun 1.4.3 (found ${Bun.version}).`)
}
