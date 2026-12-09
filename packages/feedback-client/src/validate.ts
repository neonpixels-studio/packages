import {
  OPTIONAL_FIELDS,
  type FeedbackInput,
  type FeedbackProblem,
  type ValidateFeedbackOptions,
} from "./types.ts";

/** The receiver's field limits, in characters after trimming. */
export const FEEDBACK_LIMITS = {
  message: 10_000,
  title: 120,
  email: 254,
  url: 2_000,
} as const;

type LimitField = keyof typeof FEEDBACK_LIMITS;
type FeedbackLimits = Record<LimitField, number>;

function checkLength(
  field: LimitField,
  value: string,
  limits: FeedbackLimits,
): FeedbackProblem | undefined {
  if (value.trim().length <= limits[field]) {
    return undefined;
  }
  return {
    field,
    message: `${field} must be at most ${limits[field]} characters.`,
  };
}

function checkMessage(
  value: unknown,
  limits: FeedbackLimits,
): FeedbackProblem | undefined {
  if (typeof value !== "string" || value.trim() === "") {
    return { field: "message", message: "message must be a non-empty string." };
  }
  return checkLength("message", value, limits);
}

function checkOptional(
  field: (typeof OPTIONAL_FIELDS)[number],
  value: unknown,
  limits: FeedbackLimits,
): FeedbackProblem | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    return { field, message: `${field} must be a string.` };
  }
  return checkLength(field, value, limits);
}

function resolveLimit(field: LimitField, limit: unknown): number {
  if (limit === undefined) {
    return FEEDBACK_LIMITS[field];
  }
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1) {
    throw new TypeError(`limits.${field} must be a positive whole number.`);
  }
  if (limit > FEEDBACK_LIMITS[field]) {
    throw new TypeError(
      `limits.${field} must be at most the receiver's limit of ${FEEDBACK_LIMITS[field]}.`,
    );
  }
  return limit;
}

function readGivenLimits(
  options: ValidateFeedbackOptions | undefined,
): Partial<Record<LimitField, unknown>> {
  if (
    options !== undefined &&
    (typeof options !== "object" || options === null)
  ) {
    throw new TypeError("options must be an object.");
  }
  const limits: unknown = options?.limits;
  if (limits === undefined) {
    return {};
  }
  if (typeof limits !== "object" || limits === null || Array.isArray(limits)) {
    throw new TypeError("limits must be an object.");
  }
  const unknownField = Object.keys(limits).find(
    (field) => !Object.hasOwn(FEEDBACK_LIMITS, field),
  );
  if (unknownField !== undefined) {
    throw new TypeError(`limits.${unknownField} is not a known field.`);
  }
  return Object.fromEntries(Object.entries(limits));
}

function resolveLimits(
  options: ValidateFeedbackOptions | undefined,
): FeedbackLimits {
  const given = readGivenLimits(options);
  return {
    message: resolveLimit("message", given.message),
    title: resolveLimit("title", given.title),
    email: resolveLimit("email", given.email),
    url: resolveLimit("url", given.url),
  };
}

/**
 * Lists what the receiver would reject. Never throws for any `input`; throws
 * a `TypeError` when `options` or `options.limits` is not an object, has an
 * unknown key, or holds a limit that is not a positive whole number at most
 * the receiver's.
 */
export function validateFeedback(
  input: unknown,
  options?: ValidateFeedbackOptions,
): FeedbackProblem[] {
  const limits = resolveLimits(options);
  const source: Partial<Record<keyof FeedbackInput, unknown>> =
    typeof input === "object" && input !== null ? input : {};
  const problems = [
    checkMessage(source.message, limits),
    ...OPTIONAL_FIELDS.map((field) =>
      checkOptional(field, source[field], limits),
    ),
  ];
  return problems.filter((problem) => problem !== undefined);
}
