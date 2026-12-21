import { existsSync } from "node:fs";
import { appendFile, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { analyticsSources } from "./analytics.ts";
import {
  NONE_SOURCE,
  SELF_SOURCE,
  UNSAFE_INLINE_SOURCE,
  buildContentSecurityPolicy,
  mergeCspDirectives,
  type CspDirectives,
} from "./csp.ts";
import { securityHeaders, type SecurityHeadersOptions } from "./headers.ts";
import { findInlineSources } from "./inline.ts";
import {
  DEFAULT_REPORTING_GROUP,
  FORBIDDEN_ENDPOINT_PATTERN,
  REPORTING_ENDPOINTS_HEADER,
  withReporting,
} from "./reporting.ts";
import {
  parseStructuredDictionary,
  type DictionaryEntry,
} from "./structured-dictionary.ts";

const HEADERS_FILENAME = "_headers";
const HTML_EXTENSION = ".html";
// The path pattern formatHeadersBlock writes under.
const ALL_PATHS = "/*";
const HEADER_INDENT = "  ";
const CSP_HEADER_NAME = "Content-Security-Policy";
const CSP_REPORT_ONLY_HEADER_NAME = "Content-Security-Policy-Report-Only";
const REPORTING_ENDPOINTS_NAME = REPORTING_ENDPOINTS_HEADER.toLowerCase();
const HTTPS_PROTOCOL = "https:";
// new URL accepts "https:host/path", which a browser reads as a relative path.
const HTTPS_PREFIX = "https://";
// A Reporting-Endpoints key must be a structured-fields key: lowercase only.
// withReporting also writes the name into report-to, where "*" and "." are not
// safe, so the accepted set is the intersection of the two.
const REPORT_GROUP_PATTERN = /^[a-z][a-z0-9_-]*$/;

// Directives that govern inline elements and so carry the hashes.
const SCRIPT_HASH_DIRECTIVES = ["script-src", "script-src-elem"] as const;
const STYLE_HASH_DIRECTIVES = ["style-src", "style-src-elem"] as const;
const UNSAFE_INLINE_DIRECTIVES = [
  ...SCRIPT_HASH_DIRECTIVES,
  ...STYLE_HASH_DIRECTIVES,
  "script-src-attr",
  "style-src-attr",
] as const;
const BASE_DIRECTIVES: CspDirectives = {
  "default-src": [SELF_SOURCE],
  "script-src": [SELF_SOURCE],
  "style-src": [SELF_SOURCE],
  "object-src": [NONE_SOURCE],
  "base-uri": [SELF_SOURCE],
  "form-action": [SELF_SOURCE],
  "frame-ancestors": [NONE_SOURCE],
};

export interface WriteHeadersFileOptions extends Omit<
  SecurityHeadersOptions,
  "production"
> {
  /** Sources added to the built-in first-party policy. Must not allow `'unsafe-inline'` for scripts or styles. */
  directives?: CspDirectives;
  /**
   * Where violation reports are sent. Adds `report-uri`, `report-to`, and `Reporting-Endpoints`.
   * With `reportOnly`, must be a same-origin path (`/csp-report`) or an absolute `https` URL;
   * a collector on another origin receives every report unfiltered.
   */
  reportEndpoint?: string;
  /**
   * Names the endpoint in `report-to` and `Reporting-Endpoints`. Defaults to `csp-endpoint`.
   * Lowercase letters, digits, `_`, and `-`, starting with a letter. Requires `reportEndpoint`.
   */
  reportGroup?: string;
  /**
   * Write the policy as `Content-Security-Policy-Report-Only` and skip the other security
   * headers, so the file can sit next to an enforced policy with `append`. Requires
   * `reportEndpoint`. Inline style attributes, event handlers, and `javascript:` URLs are
   * listed in the result's `unhashable` instead of throwing.
   */
  reportOnly?: boolean;
  /**
   * Allow Google Analytics (gtag.js and its collection endpoints), with the same hosts as
   * `nuxtPolicy`. Adds them to `script-src`, `img-src`, and `connect-src`; the latter two
   * also get the `default-src` sources (`'self'` plus any `default-src` sources in `directives`), because setting
   * them replaces the `default-src` fallback.
   */
  analytics?: boolean;
  /** Add to an existing `_headers` file instead of refusing to overwrite it. */
  append?: boolean;
  /** Include the production-only headers (HSTS, X-Frame-Options). Defaults to true: the file is for a deployed build. */
  production?: boolean;
}

/** A page's inline markup that no hash can cover, such as `<p style>` or `<button onclick>`. */
export interface UnhashableFile {
  /** Path relative to the output directory. */
  file: string;
  attributes: string[];
}

export interface WriteHeadersFileResult {
  path: string;
  scriptHashes: string[];
  styleHashes: string[];
  /** What must be fixed before enforcing. Always empty when enforcing, because that throws instead. */
  unhashable: UnhashableFile[];
}

export type HeadersFileErrorCode =
  | "no-html"
  | "unhashable-inline"
  | "headers-file-exists"
  | "header-already-present"
  | "unsafe-inline-directive"
  | "report-endpoint-required"
  | "invalid-report-endpoint"
  | "invalid-report-group";

/** Thrown for every way writeHeadersFile refuses to write. `files` lists the offending paths. */
export class HeadersFileError extends Error {
  override name = "HeadersFileError";
  readonly code: HeadersFileErrorCode;
  readonly files: readonly string[];

  constructor(
    code: HeadersFileErrorCode,
    message: string,
    files: readonly string[] = [],
  ) {
    super(message);
    this.code = code;
    this.files = files;
  }
}

async function findHtmlFiles(outDir: string): Promise<string[]> {
  const entries = await readdir(outDir, {
    recursive: true,
    withFileTypes: true,
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(HTML_EXTENSION))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function assertNoUnsafeInline(directives: CspDirectives): void {
  const offending = UNSAFE_INLINE_DIRECTIVES.filter((name) =>
    directives[name]?.some(
      (source) => source.toLowerCase() === UNSAFE_INLINE_SOURCE,
    ),
  );
  if (offending.length === 0) {
    return;
  }
  throw new HeadersFileError(
    "unsafe-inline-directive",
    `directives must not allow 'unsafe-inline' in ${offending.join(", ")}: the hashes replace it`,
  );
}

function isSafeHttpsUrl(endpoint: string): boolean {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : undefined;
  return (
    url?.protocol === HTTPS_PROTOCOL &&
    endpoint.toLowerCase().startsWith(HTTPS_PREFIX) &&
    !url.username &&
    !url.password
  );
}

// A path starting with // would be read as another origin without a scheme.
function isSameOriginPath(endpoint: string): boolean {
  return endpoint.startsWith("/") && !endpoint.startsWith("//");
}

function assertReportOnlyEndpoint(endpoint: string | undefined): void {
  if (!endpoint) {
    throw new HeadersFileError(
      "report-endpoint-required",
      "reportOnly needs a reportEndpoint: a report-only policy that reports nowhere does nothing",
    );
  }
  const isValid =
    !FORBIDDEN_ENDPOINT_PATTERN.test(endpoint) &&
    (isSameOriginPath(endpoint) || isSafeHttpsUrl(endpoint));
  if (!isValid) {
    throw new HeadersFileError(
      "invalid-report-endpoint",
      `reportEndpoint must be a same-origin path or an absolute https URL with no spaces, commas, semicolons, double quotes, backslashes, non-ASCII characters, or credentials: ${JSON.stringify(endpoint)}`,
    );
  }
}

function assertReportGroup(group: string | undefined): void {
  if (group === undefined || REPORT_GROUP_PATTERN.test(group)) {
    return;
  }
  throw new HeadersFileError(
    "invalid-report-group",
    `reportGroup must use lowercase letters, digits, "_", and "-", and start with a letter: ${JSON.stringify(group)}`,
  );
}

function assertReportGroupHasEndpoint(options: WriteHeadersFileOptions): void {
  if (options.reportGroup === undefined || options.reportEndpoint) {
    return;
  }
  throw new HeadersFileError(
    "report-endpoint-required",
    "reportGroup needs a reportEndpoint: the group names where reports are sent",
  );
}

function formatHeadersBlock(headers: Record<string, string>): string {
  const lines = Object.entries(headers).map(
    ([name, value]) => `${HEADER_INDENT}${name}: ${value}`,
  );
  return `${ALL_PATHS}\n${lines.join("\n")}\n`;
}

// A script-src-elem or style-src-elem the app supplied overrides script-src
// or style-src for elements, so it needs the hashes too.
function hashDirectives(
  supplied: CspDirectives,
  scriptHashes: readonly string[],
  styleHashes: readonly string[],
): CspDirectives {
  const directives: CspDirectives = {
    "script-src": scriptHashes,
    "style-src": styleHashes,
  };
  if (supplied["script-src-elem"]) {
    directives["script-src-elem"] = scriptHashes;
  }
  if (supplied["style-src-elem"]) {
    directives["style-src-elem"] = styleHashes;
  }
  return directives;
}

// img-src and connect-src fall back to default-src until they are set, so
// setting them for analytics must keep the default-src sources. A script-src-elem the app
// supplied overrides script-src for elements, so it needs the host too.
function analyticsDirectives(
  supplied: CspDirectives,
  enabled: boolean,
): CspDirectives {
  if (!enabled) {
    return {};
  }
  const sources = analyticsSources(true);
  const fallback =
    mergeCspDirectives(BASE_DIRECTIVES, supplied)["default-src"] ?? [];
  const directives: CspDirectives = {
    "script-src": sources.scripts,
    "img-src": [...fallback, ...sources.images],
    "connect-src": [...fallback, ...sources.connections],
  };
  if (supplied["script-src-elem"]) {
    directives["script-src-elem"] = [...sources.scripts];
  }
  return directives;
}

function buildHeaders(
  options: WriteHeadersFileOptions,
  scriptHashes: readonly string[],
  styleHashes: readonly string[],
): Record<string, string> {
  const supplied = options.directives ?? {};
  const directives = mergeCspDirectives(
    BASE_DIRECTIVES,
    analyticsDirectives(supplied, options.analytics ?? false),
    supplied,
    hashDirectives(supplied, scriptHashes, styleHashes),
  );
  const policy = buildContentSecurityPolicy(directives);
  const policyHeaderName = options.reportOnly
    ? CSP_REPORT_ONLY_HEADER_NAME
    : CSP_HEADER_NAME;
  const headers = options.reportOnly
    ? {}
    : securityHeaders({
        production: options.production ?? true,
        hstsPreload: options.hstsPreload,
        extraDeniedFeatures: options.extraDeniedFeatures,
      });
  if (!options.reportEndpoint) {
    return { ...headers, [policyHeaderName]: policy };
  }
  const reporting = withReporting(policy, {
    endpoint: options.reportEndpoint,
    group: options.reportGroup,
  });
  return {
    ...headers,
    [policyHeaderName]: reporting.policy,
    [REPORTING_ENDPOINTS_HEADER]: reporting.reportingEndpoints,
  };
}

interface ExistingHeaderLine {
  /** The path pattern of the block the header sits in. */
  path: string;
  name: string;
  value: string;
}

function isPathLine(line: string): boolean {
  return line.trim().startsWith("/");
}

function isHeaderLine(line: string): boolean {
  const trimmed = line.trim();
  return !isPathLine(line) && !trimmed.startsWith("#") && trimmed.includes(":");
}

function parseHeaderLine(path: string, line: string): ExistingHeaderLine {
  const colon = line.indexOf(":");
  return {
    path,
    name: line.slice(0, colon).trim().toLowerCase(),
    value: line.slice(colon + 1).trim(),
  };
}

function existingHeaderLines(content: string): ExistingHeaderLine[] {
  let path = "";
  return content.split("\n").flatMap((line) => {
    path = isPathLine(line) ? line.trim() : path;
    return isHeaderLine(line) ? [parseHeaderLine(path, line)] : [];
  });
}

function refuseReportingEndpoints(detail: string): HeadersFileError {
  return new HeadersFileError(
    "header-already-present",
    `${HEADERS_FILENAME} already sets ${REPORTING_ENDPOINTS_HEADER}, ${detail}`,
    [HEADERS_FILENAME],
  );
}

function describeValue(text: string | undefined): string {
  return text === undefined
    ? "something other than a quoted string"
    : JSON.stringify(text);
}

function groupEntries(
  line: ExistingHeaderLine,
  group: string,
  wanted: string,
): DictionaryEntry[] {
  const parsed = parseStructuredDictionary(line.value);
  if (!parsed) {
    throw refuseReportingEndpoints(
      `and it could not be read as a list of name="url" pairs; fix it, or add ${wanted} under ${ALL_PATHS}`,
    );
  }
  return parsed.filter((entry) => entry.key === group);
}

function pathsMissingGroup(
  existingLines: readonly ExistingHeaderLine[],
  group: string,
  wanted: string,
): string[] {
  const paths = [...new Set(existingLines.map((line) => line.path))];
  return paths.filter(
    (path) =>
      !existingLines
        .filter((line) => line.path === path)
        .some((line) => groupEntries(line, group, wanted).length > 0),
  );
}

// Throws unless every block that sets the header, and so at least the one for
// /*, already names the group with this URL: a second copy would add nothing,
// and a block without the group would leave report-to pointing at nothing.
function assertReportingEndpointsCover(
  existingLines: readonly ExistingHeaderLine[],
  group: string,
  endpoint: string,
): void {
  const wanted = `${group}=${JSON.stringify(endpoint)}`;
  const entries = existingLines.flatMap((line) =>
    groupEntries(line, group, wanted),
  );
  const different = entries.find((entry) => entry.text !== endpoint);
  if (different) {
    throw refuseReportingEndpoints(
      `with the "${group}" group set to ${describeValue(different.text)}, not ${JSON.stringify(endpoint)}; change it to ${wanted}, or pick another reportGroup`,
    );
  }
  const paths = existingLines.map((line) => line.path);
  const uncovered = new Set(pathsMissingGroup(existingLines, group, wanted));
  if (!paths.includes(ALL_PATHS)) {
    uncovered.add(ALL_PATHS);
  }
  if (uncovered.size > 0) {
    throw refuseReportingEndpoints(
      `without the "${group}" group under ${[...uncovered].join(", ")}; set ${wanted} in ${REPORTING_ENDPOINTS_HEADER} under each of those paths`,
    );
  }
}

interface ReportingTarget {
  group: string;
  endpoint: string;
}

function assertNoRepeatedHeaders(
  existing: readonly ExistingHeaderLine[],
  headers: Record<string, string>,
): void {
  const duplicated = Object.keys(headers).filter(
    (name) =>
      name.toLowerCase() !== REPORTING_ENDPOINTS_NAME &&
      existing.some((line) => line.name === name.toLowerCase()),
  );
  if (duplicated.length === 0) {
    return;
  }
  throw new HeadersFileError(
    "header-already-present",
    `${HEADERS_FILENAME} already sets ${duplicated.join(", ")}; appending would send both values`,
    [HEADERS_FILENAME],
  );
}

function withoutReportingEndpoints(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => name.toLowerCase() !== REPORTING_ENDPOINTS_NAME,
    ),
  );
}

// Netlify combines repeated header values and browsers enforce every
// Content-Security-Policy, so a second copy of a header would not replace the first.
// Reporting-Endpoints is the exception: a copy that adds nothing is left out.
async function persistBlock(
  headersPath: string,
  headers: Record<string, string>,
  reporting: ReportingTarget | undefined,
): Promise<void> {
  if (!existsSync(headersPath)) {
    await writeFile(headersPath, formatHeadersBlock(headers), { flag: "wx" });
    return;
  }
  const existing = existingHeaderLines(await readFile(headersPath, "utf8"));
  assertNoRepeatedHeaders(existing, headers);
  const existingReporting = existing.filter(
    (line) => line.name === REPORTING_ENDPOINTS_NAME,
  );
  const reuse = reporting !== undefined && existingReporting.length > 0;
  if (reuse) {
    assertReportingEndpointsCover(
      existingReporting,
      reporting.group,
      reporting.endpoint,
    );
  }
  const block = formatHeadersBlock(
    reuse ? withoutReportingEndpoints(headers) : headers,
  );
  await appendFile(headersPath, `\n${block}`);
}

function unhashableError(
  unhashable: readonly UnhashableFile[],
): HeadersFileError {
  const details = unhashable.flatMap(({ file, attributes }) =>
    attributes.map((attribute) => `${file}: ${attribute}`),
  );
  return new HeadersFileError(
    "unhashable-inline",
    `Inline style attributes, event handlers, and javascript: URLs cannot be covered by a hash. Move them out of the markup:\n${details.join("\n")}`,
    unhashable.map(({ file }) => file),
  );
}

async function scanSite(outDir: string) {
  const htmlFiles = await findHtmlFiles(outDir);
  if (htmlFiles.length === 0) {
    throw new HeadersFileError("no-html", `No HTML files found in ${outDir}`);
  }
  const scriptHashes = new Set<string>();
  const styleHashes = new Set<string>();
  const unhashable: UnhashableFile[] = [];
  for (const file of htmlFiles) {
    const findings = findInlineSources(await readFile(file, "utf8"));
    findings.scriptHashes.forEach((hash) => scriptHashes.add(hash));
    findings.styleHashes.forEach((hash) => styleHashes.add(hash));
    if (findings.unhashable.length > 0) {
      unhashable.push({
        file: relative(outDir, file),
        attributes: findings.unhashable,
      });
    }
  }
  return {
    scriptHashes: [...scriptHashes].sort(),
    styleHashes: [...styleHashes].sort(),
    unhashable,
  };
}

/**
 * Writes Netlify's `_headers` file for a built static site. Every inline
 * `<script>` and `<style>` element is hashed (SHA-256), so the policy needs no
 * `'unsafe-inline'`. Fails, naming the files, when the site has inline style
 * attributes or event handlers; fails when there is no HTML; refuses to
 * overwrite an existing `_headers` file unless `append` is set. With
 * `reportOnly` it writes `Content-Security-Policy-Report-Only` instead and
 * lists the unhashable markup in the result rather than failing. With `append`,
 * an existing `Reporting-Endpoints` header that already names the same group
 * and URL is reused instead of written again.
 */
export async function writeHeadersFile(
  outDir: string,
  options: WriteHeadersFileOptions = {},
): Promise<WriteHeadersFileResult> {
  assertNoUnsafeInline(options.directives ?? {});
  assertReportGroup(options.reportGroup);
  assertReportGroupHasEndpoint(options);
  if (options.reportOnly) {
    assertReportOnlyEndpoint(options.reportEndpoint);
  }
  const headersPath = join(outDir, HEADERS_FILENAME);
  if (existsSync(headersPath) && !options.append) {
    throw new HeadersFileError(
      "headers-file-exists",
      `${HEADERS_FILENAME} already exists in ${outDir}; pass append to add to it`,
      [HEADERS_FILENAME],
    );
  }
  const site = await scanSite(outDir);
  if (site.unhashable.length > 0 && !options.reportOnly) {
    throw unhashableError(site.unhashable);
  }
  const headers = buildHeaders(options, site.scriptHashes, site.styleHashes);
  await persistBlock(
    headersPath,
    headers,
    options.reportEndpoint
      ? {
          group: options.reportGroup ?? DEFAULT_REPORTING_GROUP,
          endpoint: options.reportEndpoint,
        }
      : undefined,
  );
  return {
    path: headersPath,
    scriptHashes: site.scriptHashes,
    styleHashes: site.styleHashes,
    unhashable: site.unhashable,
  };
}
