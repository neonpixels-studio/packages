# @neon-pixels/stripe

## 1.0.1

### Patch Changes

- f2c9894: Update development dependencies; no change to the published API or peer ranges.

## 1.0.0

### Major Changes

- 9422ae8: First stable release. From 1.0.0 on, this package follows semantic versioning: a breaking change ships only in a new major version. This entry adds no code change of its own. Move your range to `^1.0.0`, and set every `scripts-version` workflow input to `1.0.0` once it is on npm.

## 0.14.0

### Minor Changes

- 491a71a: Report a cancellation that Stripe stores in `cancel_at`. `SubscriptionData` gains a required `cancelAt: Date | null` field (filled by `extractSubscriptionData`), and the new `willSubscriptionEnd(data)` helper answers "will this subscription end instead of renewing" from both `cancelAt` and `cancelAtPeriodEnd`. Apps that store `SubscriptionData` need a nullable column for `cancelAt` (backfill it by re-fetching stored subscriptions from Stripe, since existing rows stay `null` until their next webhook), and code that builds a `SubscriptionData` by hand (for example in tests) must now include `cancelAt`.

### Patch Changes

- 597995f: Update development dependencies. Nothing changes for users: no runtime dependency or peer range changed.

## 0.13.0

No changes in this release.

## 0.12.0

### Minor Changes

- fde6139: Add `isForReplacedSubscription` to skip webhook events for a different subscription while the stored one is still entitled, and use it in the README webhook example.

## 0.11.0

No changes in this release.

## 0.10.0

### Minor Changes

- d4a14e4: `createStripeClient` takes an optional second argument of Stripe client options (such as `apiVersion`) and passes it to the `Stripe` constructor. With no options the call is unchanged.

## 0.9.0

No changes in this release.

## 0.8.0

### Minor Changes

- f40b052: Add `isSameSecondEvent` to detect events that tie with the last applied event's `created` second, and update the webhook example to re-fetch the subscription on a tie.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- ec08e6c: Add @neon-pixels/stripe with a Stripe client, webhook verification with typed errors, subscription mapping, owner resolution, and checkout and billing portal helpers.
