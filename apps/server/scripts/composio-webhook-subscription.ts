#!/usr/bin/env bun
// Subscribes this deployment to Composio webhook events (new Gmail messages and
// expired connections) at <public URL>/webhooks/composio. A Composio project has
// one subscription; an existing one is shown, never replaced. The signing secret
// is printed once: set it as COMPOSIO_WEBHOOK_SECRET.
//
//   bun scripts/composio-webhook-subscription.ts [--url https://api.example.com] [--apply]

import { config } from '../src/config'
import { composioRequest } from '../src/lib/composio'

const EVENTS = ['composio.trigger.message', 'composio.connected_account.expired']

type Subscription = { id: string; webhook_url: string; enabled_events: string[]; secret?: string }

async function main(): Promise<void> {
  if (!config.byos.composio.apiKey) throw new Error('Set NGERTIIN_COMPOSIO_API_KEY first')
  const urlFlag = process.argv.indexOf('--url')
  const base = (urlFlag >= 0 ? process.argv[urlFlag + 1] : config.auth.publicBaseUrl)?.replace(/\/$/, '')
  const webhookUrl = `${String(base)}/webhooks/composio`

  if (!webhookUrl.startsWith('https://')) throw new Error(`Composio needs an HTTPS URL, got ${webhookUrl}`)
  const { items } = await composioRequest<{ items: Subscription[] }>('GET', '/webhook_subscriptions')
  const existing = items[0]

  if (existing) {
    const missing = EVENTS.filter((event) => !existing.enabled_events.includes(event))

    console.log(`Subscription ${existing.id} → ${existing.webhook_url}`)
    if (existing.webhook_url !== webhookUrl) console.log(`  differs from ${webhookUrl}; change it in Composio`)
    if (missing.length) console.log(`  missing events: ${missing.join(', ')}`)

    return
  }
  if (!process.argv.includes('--apply')) {
    console.log(`Would subscribe ${webhookUrl} to ${EVENTS.join(', ')} (pass --apply)`)

    return
  }
  const created = await composioRequest<Subscription>('POST', '/webhook_subscriptions', {
    webhook_url: webhookUrl,
    enabled_events: EVENTS,
    version: 'V3',
  })

  console.log(`Created subscription ${created.id} → ${created.webhook_url}`)
  console.log(`COMPOSIO_WEBHOOK_SECRET=${String(created.secret)}`)
}

await main()
