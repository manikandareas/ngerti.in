if (typeof Bun.Image !== 'function') {
  throw new Error(`Ngertiin requires Bun.Image. Use Bun 1.4.3 (found ${Bun.version}).`)
}
