declare module "nuxt/schema" {
  interface RuntimeConfig {
    clerk: { secretKey: string; jwtKey: string; webhookSigningSecret: string };
    disableSignups: boolean;
    auth: { authorizedParties: string[]; nativeOrigins?: string[] };
  }
  interface PublicRuntimeConfig {
    clerk: { publishableKey: string };
    auth: { deferredPaths: string[]; apiOrigin?: string };
  }
}

export {};
