import type { ConsentConfigInput } from "../lib/consent-config.ts";
import type { AppearanceSetting } from "../lib/types.ts";

declare module "nuxt/schema" {
  interface AppConfigInput {
    appearance?: AppearanceSetting | boolean;
    consent?: ConsentConfigInput;
  }
}

export {};
