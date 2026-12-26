// Operator-only sandbox probe. Never grants access or submits payment.
import { createCheckout } from '../src/lib/polar/provider'

console.log((await createCheckout()).url)
