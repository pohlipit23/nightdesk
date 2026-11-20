import { z } from "zod";
import {
  API_ERROR_CODES,
  FIELD_ERROR_KEY_PATTERN,
  MAX_FIELD_ERROR_MESSAGE,
  MAX_FIELD_ERRORS,
  type ApiError,
  type ApiErrorBody,
} from "../errors";

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);

export const FieldErrorsSchema = z
  .record(z.string().regex(FIELD_ERROR_KEY_PATTERN), z.string().min(1).max(MAX_FIELD_ERROR_MESSAGE))
  .refine((fields) => Object.keys(fields).length <= MAX_FIELD_ERRORS, { message: "too_many_fields" })
  // z.toJSONSchema cannot express the refine; publish the same limit for schema-based clients.
  .meta({ maxProperties: MAX_FIELD_ERRORS });

export const ApiErrorSchema = z.strictObject({
  code: ApiErrorCodeSchema,
  message: z.string().min(1).max(200),
  retryAfter: z.number().int().min(1).optional(),
  fields: FieldErrorsSchema.optional(),
  correlationId: z.string().min(1).max(64),
}) satisfies z.ZodType<ApiError>;

export const ErrorBodySchema = z.strictObject({
  error: ApiErrorSchema,
}) satisfies z.ZodType<ApiErrorBody>;
