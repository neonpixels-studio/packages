# @neon-pixels/security

Security response headers, a Content-Security-Policy (CSP) builder, a build step that writes a hashed policy for static sites, and a parser for CSP violation reports. No framework dependency and no runtime dependency beyond Node built-ins.

## Install

```sh
pnpm add @neon-pixels/security
```

## Usage

### Headers

```ts
import { securityHeaders } from "@neon-pixels/security";

securityHeaders({
  production: process.env.NODE_ENV === "production",
  hstsPreload: false,
  extraDeniedFeatures: ["payment"],
});
```

Always returns `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a `Permissions-Policy` denying `camera`, `microphone`, `geolocation`, and any `extraDeniedFeatures`. With `production: true` it also adds `Strict-Transport-Security: max-age=63072000; includeSubDomains` (plus `preload` when `hstsPreload` is set) and `X-Frame-Options: DENY`. Leave `preload` off until you mean it: list submission is hard to undo.

### Content-Security-Policy

```ts
import {
  buildContentSecurityPolicy,
  clerkOriginFromPublishableKey,
  generateCspNonce,
  sentryOriginFromDsn,
  withReporting,
} from "@neon-pixels/security";

const clerkOrigin = clerkOriginFromPublishableKey(key);
const sentryOrigin = sentryOriginFromDsn(dsn);
const nonce = generateCspNonce();
const policy = buildContentSecurityPolicy(
  {
    "default-src": ["'self'"],
    "script-src": ["'self'", ...(clerkOrigin ? [clerkOrigin] : [])],
    "connect-src": ["'self'", ...(sentryOrigin ? [sentryOrigin] : [])],
  },
  { nonce },
);
const { policy: reporting, reportingEndpoints } = withReporting(policy, {
  endpoint: "/csp-report",
});
```

- `buildContentSecurityPolicy(directives, { nonce })` joins a typed directive map into a policy string and de-duplicates sources. An empty list writes a bare directive (`upgrade-insecure-requests`). With `nonce` it adds `'nonce-...'` to `script-src` (a missing `script-src` starts from the `default-src` sources). A source containing whitespace, `;`, or `,` throws a `TypeError`, so a value cannot inject another directive.
- `mergeCspDirectives(...maps)` merges directive maps and de-duplicates.
- `generateCspNonce()` returns 16 random bytes, base64 encoded. Use a new one per response.
- `clerkOriginFromPublishableKey(key)` and `sentryOriginFromDsn(dsn)` return the origin to allow, or `undefined` for a missing or malformed value. Filter the `undefined` out before passing sources.
- `sentryReportEndpointFromDsn(dsn, { environment })` builds Sentry's CSP report endpoint (`https://<host>/api/<project id>/security/?sentry_key=<public key>`, keeping any path prefix in the DSN) for `reportEndpoint`. `environment` is optional and added as `sentry_environment`. It returns `undefined` for an empty or missing DSN, and throws a `TypeError` (the message never contains the DSN) when the DSN is set but is not `https`, has no public key, has no numeric project id, or has a path containing `;`, `,`, `\`, quotes, or whitespace.
- `withReporting(policy, { endpoint, group })` adds `report-uri` and `report-to` (replacing any already there) and returns `{ policy, reportingEndpoints }`. Send `reportingEndpoints` as the `Reporting-Endpoints` header. `group` defaults to `csp-endpoint`.

### Nuxt report-only preset

```ts
import { nuxtReportOnlyPolicy } from "@neon-pixels/security";

const { headers } = nuxtReportOnlyPolicy({
  clerkPublishableKey,
  sentryDsn,
  analytics: true,
  reportEndpoint: "/csp-report",
});
```

Returns `{ policy, headers }`. `headers` holds `Content-Security-Policy-Report-Only` (and `Reporting-Endpoints` when `reportEndpoint` is set). The policy allows Clerk, Cloudflare Turnstile, Sentry, optionally Google Analytics (`https://www.googletagmanager.com` in `script-src`, `connect-src`, and `img-src`, the Google Analytics hosts in `connect-src` and `img-src`, and the `https://www.google.com` collect endpoint in `connect-src` only), and `'unsafe-inline'` scripts for Nuxt's inline payload. It only reports; whether to enforce it, and how to move off `'unsafe-inline'`, is up to the app.

### Enforcing in Nuxt

`nuxtPolicy` is the enforced counterpart of the report-only preset. It shares its Clerk, Sentry, Turnstile, and Google Analytics source lists with the report-only preset, but scripts need a per-response nonce instead of `'unsafe-inline'`, and it has no `'unsafe-eval'`. It is narrower than the report-only preset: it has no `blob:` script source and no `manifest-src`.

Both presets allow Clerk's bot protection, built from one shared constant: `https://*.protect.clerk.com` in `script-src` and `frame-src`, and `https://*.protect.clerk.com:*` in `connect-src`. The port is a wildcard because Clerk's probe requests go to random hosts on varying ports (443, 992, 2082, 8443, 18443 and others), and Clerk documents this form. It is limited to Clerk's own domain; no other directive has a wildcard port.

```ts
import { nuxtPolicy } from "@neon-pixels/security";

const { policy, headers } = nuxtPolicy({
  clerkPublishableKey,
  sentryDsn,
  analytics: true,
  reportEndpoint: "/csp-report",
  nonce, // from nonceForContext(event.context)
  development: import.meta.dev,
});
```

Returns `{ policy, directives, headers }`. `headers` holds `Content-Security-Policy` (and `Reporting-Endpoints` when `reportEndpoint` is set). Without a `nonce` the policy is still valid and allows no inline script, which is the right policy for responses that are not rendered pages. `development: true` also allows `'unsafe-eval'` scripts, `ws:` and `wss:` connections, and `'self'` frames for the Nuxt dev server, and nothing else. `nuxtPolicy`, `addNonceToScripts`, and `addNonceToScriptTags` throw a `TypeError` for a nonce that is not base64.

To add your own sources, pass the result's `directives` (nonce included) through `mergeCspDirectives` and build the header from the merged map. `nuxtPolicy` has no options for individual services beyond the ones above.

```ts
import {
  buildContentSecurityPolicy,
  mergeCspDirectives,
  nuxtPolicy,
} from "@neon-pixels/security";

const { directives } = nuxtPolicy({ nonce });
const policy = buildContentSecurityPolicy(
  mergeCspDirectives(directives, {
    "img-src": ["https://images.example.com"],
    "connect-src": ["https://api.example.com"],
  }),
);
```

The nonce helpers run in a server runtime and in an edge runtime. They import no Nuxt, Nitro, h3, or Node built-in:

- `nonceForContext(context)` returns the nonce stored on a request context object (such as `event.context`), creating and storing one on first call. The server render and the response header therefore use the same value.
- `addNonceToScripts(html, nonce)` sets `nonce` on every `<script>` opening tag in an HTML chunk, replacing any existing `nonce` attribute and leaving other attributes as they were. Text that only looks like a tag inside a script body, a comment, or an attribute value is left alone.
- `addNonceToScriptTags(tags, nonce)` sets the nonce on every script entry in a list of resolved head tags (the shape unhead passes to `tags:resolve`), in every position.

Two plugins connect them to Nuxt. A Nitro plugin, `server/plugins/csp.ts`:

```ts
import type { H3Event } from "h3";
import {
  addNonceToScripts,
  nonceForContext,
  nuxtPolicy,
} from "@neon-pixels/security";

const SCRIPT_SECTIONS = ["head", "bodyAppend"] as const;

function sendPolicy(event: H3Event, nonce?: string) {
  const { headers } = nuxtPolicy({
    clerkPublishableKey: useRuntimeConfig(event).public.clerkPublishableKey,
    nonce,
    development: import.meta.dev,
  });
  for (const [name, value] of Object.entries(headers)) {
    setResponseHeader(event, name, value);
  }
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("render:html", (html, { event }) => {
    const nonce = nonceForContext(event.context);
    sendPolicy(event, nonce);
    // Only the sections that hold nothing but unhead's own tags. "body" and
    // "bodyPrepend" can carry app markup (v-html, teleports) and must never
    // receive a trusted nonce.
    for (const section of SCRIPT_SECTIONS) {
      html[section] = html[section].map((chunk) =>
        addNonceToScripts(chunk, nonce),
      );
    }
  });
  // Runs first for every request. A rendered page overwrites this policy in
  // render:html above.
  nitroApp.hooks.hook("request", (event) => {
    sendPolicy(event);
  });
});
```

The no-nonce policy is set in the `request` hook rather than `beforeResponse` because h3 skips `beforeResponse` for redirects and for responses a handler sends itself, which would leave them without a Content-Security-Policy. Apps on the Nuxt layer get this from `@neon-pixels/nuxt-base`, whose `cspNonce` plugin already does it.

And a server-only Nuxt plugin, `app/plugins/cspNonce.server.ts`, that stamps the head script tags unhead resolves, including `bodyOpen` scripts the Nitro plugin does not touch:

```ts
import {
  addNonceToScriptTags,
  nonceForContext,
  type ResolvedHeadTag,
} from "@neon-pixels/security";

export default defineNuxtPlugin((nuxtApp) => {
  const event = useRequestEvent();
  const head = nuxtApp.ssrContext?.head;
  if (!event || !head?.hooks) {
    return;
  }
  const nonce = nonceForContext(event.context);
  head.hooks.hook("tags:resolve", (context) => {
    addNonceToScriptTags(context.tags as ResolvedHeadTag[], nonce);
  });
});
```

Scripts that unhead adds in the browser after a client-side navigation get no nonce, so register inline head scripts during the server render, and merge the hosts of any external script into `script-src`. If you add a `script-src-elem` directive of your own, add the nonce to it too, because it takes precedence over `script-src` for `<script>` elements.

A nonce only works when every HTML response is rendered per request. With `prerender`, or with `swr`, `isr`, or `cache` route rules, the HTML and its header are reused, so a nonce is either shared between visitors or missing from the page; keep those routes on `nuxtReportOnlyPolicy` or serve them a hash-based policy.

Anything passed to a `useHead` script, especially `innerHTML`, must be developer-controlled, never user input.

### Static sites on Netlify: `@neon-pixels/security/netlify`

```ts
import { writeHeadersFile } from "@neon-pixels/security/netlify";

await writeHeadersFile("dist", {
  directives: { "img-src": ["'self'", "data:"] },
  reportEndpoint: "/csp-report",
});
```

Run it after the site is built. It reads every `.html` file under the output directory, hashes each inline `<script>` and `<style>` element (SHA-256), and writes Netlify's `_headers` file for `/*` with the security headers and a policy that carries those hashes and no `'unsafe-inline'` in `script-src` or `style-src`. The built-in policy is first-party only (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`); `directives` adds sources to it.

`analytics: true` allows Google Analytics with the same hosts as `nuxtPolicy`: `https://www.googletagmanager.com` in `script-src`, `img-src`, and `connect-src`, the Google Analytics hosts in `img-src` and `connect-src`, and `https://www.google.com` (the collect endpoint) in `connect-src` only. Because setting `img-src` and `connect-src` stops them falling back to `default-src`, both also get the `default-src` sources (`'self'` plus any you pass for `default-src`), together with any sources you pass for them in `directives`. Without it the file is unchanged.

Options: `directives`, `analytics`, `reportEndpoint`, `reportGroup`, `reportOnly`, `production` (default `true`), `hstsPreload`, `extraDeniedFeatures`, and `append`. It returns `{ path, scriptHashes, styleHashes, unhashable }`; `unhashable` is always empty unless `reportOnly` is set.

It throws `HeadersFileError` (check `error.code` and `error.files`) when:

- `unhashable-inline`: a page has an inline `style` attribute, an event handler such as `onclick`, or a `javascript:` URL. A hash cannot cover those. `error.files` lists each file once (relative to the output directory) and the message lists every offending attribute.
- `no-html`: the directory holds no HTML, which usually means the wrong directory.
- `headers-file-exists`: a `_headers` file is already there. Pass `append: true` to add to it.
- `header-already-present`: with `append`, the existing file already sets one of the headers being written (`Content-Security-Policy` for example). Two values would both apply. `Reporting-Endpoints` is the exception: see "Next to an enforced policy" below.
- `unsafe-inline-directive`: `directives` allows `'unsafe-inline'` for scripts or styles.
- `report-endpoint-required`: `reportOnly` or `reportGroup` is set without `reportEndpoint`. A report-only policy that reports nowhere does nothing.
- `invalid-report-group`: `reportGroup` is not a name made of lowercase letters, digits, `_`, and `-`, starting with a letter.
- `invalid-report-endpoint`: with `reportOnly`, `reportEndpoint` is not a same-origin path (`/csp-report`) or an absolute `https` URL, or it contains spaces, commas, semicolons, double quotes, backslashes, non-ASCII characters, or credentials.

#### Rolling out a hashed policy with `reportOnly`

```ts
import { sentryReportEndpointFromDsn } from "@neon-pixels/security";

const reportEndpoint = sentryReportEndpointFromDsn(process.env.SENTRY_DSN, {
  environment: "preview",
});
// reportOnly needs an endpoint, so skip the step in a build without Sentry.
if (reportEndpoint) {
  await writeHeadersFile("dist", {
    reportOnly: true,
    append: true,
    reportEndpoint,
  });
}
```

`reportOnly: true` writes the same policy under `Content-Security-Policy-Report-Only` and writes no `Content-Security-Policy`. It also leaves out `X-Content-Type-Options` and the other security headers, so the file can be appended (`append: true`) next to a site's existing headers without setting any header twice. `production`, `hstsPreload`, and `extraDeniedFeatures` have no effect in this mode, because no security headers are written. The policy string is identical to the enforced one for the same input. Inline `style` attributes, event handlers, and `javascript:` URLs do not throw in this mode; they come back as `unhashable: [{ file, attributes }]` so the build can print them.

1. Publish report-only next to the existing policy.
2. Fix what the reports show and what `unhashable` lists.
3. In one change, drop `reportOnly` and remove the old `Content-Security-Policy`, `Reporting-Endpoints`, and security headers from the existing headers, because enforced mode writes them again and `append` refuses duplicates (except a `Reporting-Endpoints` header that matches). Enforced mode also throws on unhashable markup again.

A cross-origin `reportEndpoint` (a hosted collector) receives every report unfiltered, including the blocked and document URLs. Reports are only as private as the collector.

#### Next to an enforced policy

`reportGroup` names the endpoint in `report-to` and in `Reporting-Endpoints` (default `csp-endpoint`). With `append`, an existing `Reporting-Endpoints` header is read as a structured-fields dictionary (RFC 8941), so several groups and quoted URLs holding commas or equals signs are handled. When it already names the same group with the same URL, `writeHeadersFile` leaves it alone and writes only the report-only policy:

```ts
// _headers already holds:
//   /*
//     Content-Security-Policy: default-src 'self'; report-uri /csp-report; report-to csp-endpoint
//     Reporting-Endpoints: csp-endpoint="/csp-report"
await writeHeadersFile("dist", {
  reportOnly: true,
  append: true,
  reportEndpoint: "/csp-report",
});
// Appends Content-Security-Policy-Report-Only with `report-to csp-endpoint`,
// and no second Reporting-Endpoints header.
```

The group must be set under `/*` and in every other block that sets `Reporting-Endpoints`, since a more specific block could otherwise replace it. If the existing header names the group with a different URL, or a block does not name the group at all, `header-already-present` is thrown and the message says what to add. To report to a different place, pass another `reportGroup` and add `<group>="<url>"` to the existing `Reporting-Endpoints` header yourself. Any other header that is already set still throws.

### CSP reports

```ts
import {
  assertBodyWithinLimit,
  assertContentLengthWithinLimit,
  parseCspReports,
} from "@neon-pixels/security";

const MAX_BYTES = 16 * 1024;
assertContentLengthWithinLimit(
  request.headers.get("content-length"),
  MAX_BYTES,
);
const body = await request.text();
assertBodyWithinLimit(body, MAX_BYTES);

const result = parseCspReports({
  contentType: request.headers.get("content-type"),
  body,
});
if (!result.ok) {
  // result.reason: "unsupported-content-type" | "malformed-body"
}
```

`parseCspReports` accepts `application/csp-report`, `application/reports+json`, and `application/json`. It returns `{ ok: true, violations }` with at most 20 violations, every field cut to 512 characters, and every URL stripped of its query string, fragment, and credentials. It never throws: an unknown content type or a body that is not a JSON object or array returns `{ ok: false, reason }`.

`assertContentLengthWithinLimit(header, maxBytes)` and `assertBodyWithinLimit(body, maxBytes)` throw `PayloadTooLargeError`, which carries `status` 413. A missing or non-numeric `Content-Length` passes the first check, so always run the second on the body you read. The body check runs after the body is in memory: for chunked uploads, also cap the read itself with your framework's body-size option. This package does not store, forward, or prune reports.
