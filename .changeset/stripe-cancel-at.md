---
"@neon-pixels/stripe": minor
---

Report a cancellation that Stripe stores in `cancel_at`. `SubscriptionData` gains a required `cancelAt: Date | null` field (filled by `extractSubscriptionData`), and the new `willSubscriptionEnd(data)` helper answers "will this subscription end instead of renewing" from both `cancelAt` and `cancelAtPeriodEnd`. Apps that store `SubscriptionData` need a nullable column for `cancelAt` (backfill it by re-fetching stored subscriptions from Stripe, since existing rows stay `null` until their next webhook), and code that builds a `SubscriptionData` by hand (for example in tests) must now include `cancelAt`.
