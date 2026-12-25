// Jest hands a test a copy of `process.env`, so only the environment itself can set the zone.
const Base = require(require('jest-expo/jest-preset').testEnvironment)

module.exports = class NewYork extends (Base.default ?? Base) {
  zone = process.env.TZ

  constructor(...args) {
    process.env.TZ = 'America/New_York'
    super(...args)
  }

  async teardown() {
    if (this.zone === undefined) delete process.env.TZ
    else process.env.TZ = this.zone
    await super.teardown()
  }
}
