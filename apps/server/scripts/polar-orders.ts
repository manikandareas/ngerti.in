// Read-only input to reconcile-polar.py. Never include customer data or checkout URLs.
import { config } from '../src/config'
import { closeDb, connectDb } from '../src/lib/db'
import { accounts } from '../src/lib/polar/billing'

if (!config.cloud.payments || !config.cloud.fixtures)
  throw new Error('Polar sandbox billing is disabled')
await connectDb()
try {
  for await (const row of accounts().find()) {
    for (const order of row.orders) {
      console.log(
        JSON.stringify({
          id: order.id,
          delivery: row.delivery?.[order.id],
          status: order.status,
          currency: order.currency,
          total: order.total_amount,
          tax: order.tax_amount,
          refunded: order.refunded_amount + order.refunded_tax_amount,
          platformFee: order.platform_fee_amount,
          feeCurrency: order.platform_fee_currency,
        }),
      )
    }
  }
} finally {
  await closeDb()
}
