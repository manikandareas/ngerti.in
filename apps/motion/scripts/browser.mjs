import { chromium } from 'playwright-core'

export const chromePath = process.env.HYPERFRAMES_BROWSER_PATH || chromium.executablePath()

export function browser() {
  return chromium.launch({ executablePath: process.env.HYPERFRAMES_BROWSER_PATH || undefined })
}
