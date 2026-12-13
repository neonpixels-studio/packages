# @neon-pixels/stripe

The Stripe-facing mechanics for a subscription app: a client, webhook verification, subscription mapping, and checkout and billing portal helpers. Prices, plans, limits, and your subscriptions table stay in your app. Nothing here reads `process.env` or a framework's runtime config; pass every value in.

## Install

```sh
pnpm add @neon-pixels/stripe stripe
```

`stripe` is a peer dependency (`^23.0.0`). Your installed SDK version is the API version pin; this package never passes one.

## Usage

```ts
import type Stripe from "stripe";
import {
  constructWebhookEvent,
  createBillingPortalSession,
  createCheckoutSession,
  createStripeClient,
  extractSubscriptionData,
  isEntitledStatus,
  isForReplacedSubscription,
  isSameSecondEvent,
  isStaleEvent,
  resolveSubscriptionOwner,
  InvalidSignatureError,
  MissingSignatureError,
} from "@neon-pixels/stripe";

const stripe = createStripeClient(secretKeyFromYourConfig);

const session = await createCheckoutSession(stripe, {
  customerId, // or customerEmail
  priceId,
  userId: user.id, // your own users.id, not the auth provider's id
  successUrl,
  cancelUrl,
  trialDays: 14, // omit for no trial
});

const portal = await createBillingPortalSession(stripe, {
  customerId,
  returnUrl,
});
```

### Webhook handler

```ts
let event: Stripe.Event;
try {
  event = constructWebhookEvent({ stripe, rawBody, signature, secret });
} catch (error) {
  if (
    error instanceof MissingSignatureError ||
    error instanceof InvalidSignatureError
  ) {
    return respond(400);
  }
  // MissingWebhookSecretError is a server problem: answer 5xx so Stripe retries
  throw error;
}

if (!event.type.startsWith("customer.subscription.")) {
  return respond(200); // handle other event types separately
}

const owner = await resolveSubscriptionOwner(event, {
  findByCustomerId,
  findByUserId,
});
// lastEventCreatedAt is the `created` time of the last event you applied
const payload = event.data.object as Stripe.Subscription;
// Skip an event for a different subscription while the stored one is still
// entitled: a customer who set the old subscription to cancel at period end
// and started a new one gets the old one's `deleted` event later, with a
// newer `created`, and applying it would cancel the new subscription.
// Skipped events are not redelivered: when the stored subscription ends,
// re-fetch with stripe.subscriptions.list to store its replacement.
// owner.stored is { subscriptionId, status }, returned by your lookups from
// your own table.
if (
  owner &&
  !isStaleEvent(event, owner.lastEventCreatedAt) &&
  !isForReplacedSubscription(payload, owner.stored)
) {
  // Only customer.subscription.* events reach here (guarded above). `created`
  // has one-second resolution. On a tie the order is unknown, so
  // re-fetch the current state; apply the payload only when strictly newer.
  const subscription = isSameSecondEvent(event, owner.lastEventCreatedAt)
    ? await stripe.subscriptions.retrieve(payload.id)
    : payload;
  const data = extractSubscriptionData(subscription);
  const entitled = isEntitledStatus(data.status);
}
```

### API

- `createStripeClient(secretKey, options?)` returns a `Stripe` client. Throws `MissingSecretKeyError` for an empty key, with or without `options`. `options` is the `stripe` SDK's config object (`Stripe.StripeConfig`) and is passed straight to the constructor. With no options the installed SDK's default API version applies. To pin the version, pass `createStripeClient(key, { apiVersion })`. The API version decides the shape of the objects and webhook payloads you parse, so pin it (and keep the webhook endpoint on the same version in Stripe) if your handlers depend on a specific shape. The SDK's TypeScript types always describe the installed SDK's version, so a different pinned version can make them and helpers such as `extractSubscriptionData` disagree with the real payload.
- `constructWebhookEvent({ stripe, rawBody, signature, secret })` verifies the signature against the raw body and returns the event. Empty or whitespace-only values count as missing. Throws `MissingWebhookSecretError`, `MissingSignatureError`, or `InvalidSignatureError` (all extend `StripeKitError`, which has a `code`). Other errors are rethrown unchanged.
- `extractSubscriptionData(subscription)` returns `subscriptionId`, `customerId`, `status`, `priceId`, `currentPeriodEnd`, `cancelAtPeriodEnd`, `cancelAt`, and `trialEnd` (dates are `Date` or `null`). Stripe stores a scheduled cancellation in `cancel_at_period_end` or, with flexible billing mode (for example a customer portal cancellation), in `cancel_at` with `cancel_at_period_end` left `false`, so never test `cancelAtPeriodEnd` alone. If you store `SubscriptionData` in your own table, add a nullable timestamp column for `cancelAt`. After adding the column, backfill it by re-fetching stored subscriptions from Stripe and saving `extractSubscriptionData(subscription)`; existing rows stay `null` until their next webhook.
- `willSubscriptionEnd(data)` is `true` when the subscription will end instead of renewing, that is when `cancelAtPeriodEnd` is `true` or `cancelAt` is not `null`. Use it as the one "will not renew" check; it accepts `SubscriptionData` or any object with those two fields. `cancelAt` can be later than `currentPeriodEnd`, in which case the subscription still renews until that date, so show `cancelAt` as the end date. It only covers scheduled cancellations; use `isEntitledStatus` for one that has already ended.
- `resolveSubscriptionOwner(event, { findByCustomerId, findByUserId })` looks the owner up by the Stripe customer id first, then by `metadata.userId`. Works on events whose object is a subscription or checkout session (it reads `customer` and `metadata.userId`). Resolves to `undefined` when neither matches.
- `isEntitledStatus(status)` is `true` for `active`, `trialing`, and `past_due`.
- `isStaleEvent(event, lastAppliedAt)` is `true` when the event is strictly older than the last one you applied. Pass that event's `created` time (`new Date(event.created * 1000)`), not when you processed it. An equal timestamp is not stale, so this cannot order two events from the same second; use `isSameSecondEvent` for that.
- `isSameSecondEvent(event, lastAppliedAt)` is `true` when the event's `created` second equals `lastAppliedAt` (same contract as `isStaleEvent`), and `false` when nothing was applied yet. On a tie, re-fetch with `stripe.subscriptions.retrieve` instead of applying the event payload, as in the webhook example. This assumes events for one owner are applied one at a time; serialize concurrent handlers per owner.
- `isForReplacedSubscription(subscription, stored)` is `true` when the event's subscription id differs from `stored.subscriptionId` and `isEntitledStatus(stored.status)` is `true`, and `false` when nothing is stored (`null`, `undefined`, or no subscription id or status), so the first subscription is always applied. It guards the case `isStaleEvent` cannot: the old subscription's late `deleted` or `updated` event overwriting a newer, live one. It does not apply a new subscription while the old one is still entitled: that subscription's events are skipped too. A skipped event is not redelivered once you answer 2xx, so after you apply the old subscription's final event, or whenever you need the current subscription, call `stripe.subscriptions.list` for the customer and apply the live one.
- `createCheckoutSession(stripe, params)` creates a subscription checkout session and writes `userId` to `client_reference_id`, session metadata, and subscription metadata. A trial is added only when `trialDays` is a positive whole number. `buildCheckoutSessionParams` returns the parameters without calling Stripe.
- `createBillingPortalSession(stripe, { customerId, returnUrl })` returns `{ url }`.
- `PlanLimitError(message, { plan, limit })` has `status` 403, `code` `plan_limit_reached`, `plan`, and `limit`. You write the message.
