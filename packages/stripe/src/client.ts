import Stripe from "stripe";
import { MissingSecretKeyError } from "./errors.ts";

/**
 * Without `options` no API version is passed on purpose: the installed
 * `stripe` SDK version is the pin. Pass `{ apiVersion }` to pin it yourself.
 */
export function createStripeClient(
  secretKey: string,
  options?: Stripe.StripeConfig,
): Stripe {
  if (!secretKey?.trim()) {
    throw new MissingSecretKeyError();
  }
  return new Stripe(secretKey, options);
}
