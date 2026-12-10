import { Hono } from 'hono'

import { devInboxEnabled, listDevEmails } from '@/lib/dev-inbox'

/** Local development inbox for emails (sign-in codes included); 404 everywhere else. */
export const devInboxRoutes = new Hono()

devInboxRoutes.get('/', (c) => {
  if (!devInboxEnabled()) return c.notFound()
  c.header('Cache-Control', 'no-store')

  return c.json({ messages: listDevEmails() })
})
