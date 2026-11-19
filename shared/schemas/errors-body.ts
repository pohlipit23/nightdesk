import { z } from "zod";
import { API_ERROR_CODES, type ApiError, type ApiErrorBody } from "../errors";

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);

export const ApiErrorSchema = z.strictObject({
  code: ApiErrorCodeSchema,
  message: z.string().min(1).max(200),
  retryAfter: z.number().int().min(1).optional(),
  correlationId: z.string().min(1).max(64),
}) satisfies z.ZodType<ApiError>;

export const ErrorBodySchema = z.strictObject({
  error: ApiErrorSchema,
}) satisfies z.ZodType<ApiErrorBody>;
