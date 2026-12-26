// Operator-only sandbox probe. Never grants access or submits payment.
import { polarConfig } from '../src/config/polar'
import { createCheckout } from '../src/lib/polar/provider'

if (!polarConfig.sandbox) throw new Error('This probe requires the sandbox')
console.log((await createCheckout()).url)
