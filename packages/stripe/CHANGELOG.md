# @neon-pixels/stripe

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
