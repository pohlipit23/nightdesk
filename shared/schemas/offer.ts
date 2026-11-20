import { z } from "zod";
import { MoneySchema } from "./search";

export const RoomsParamsSchema = z.strictObject({
  // The session-bound id the search routes issue, criteria MAC included; the same limit as POST /api/stays.
  searchId: z.string().min(1).max(512),
});

export const RoomsQuerySchema = z.strictObject({
  propertyId: z.string().min(1).max(128),
  // The currency of the search that produced searchId. Unsupported values fall back to the default.
  currency: z.string().max(8).optional(),
});
export type RoomsQuery = z.infer<typeof RoomsQuerySchema>;

export const OfferRoomSchema = z.strictObject({
  idx: z.number().int().min(0),
  name: z.string(),
  boardBasis: z.string().nullable(),
  boardCode: z.string().nullable(),
  beds: z.array(z.string()),
  occupancy: z.number().nullable(),
  areaSqm: z.number().nullable(),
  amenities: z.array(z.string()),
  images: z.array(z.string()),
  propertyRoomId: z.string().nullable(),
});
export type OfferRoom = z.infer<typeof OfferRoomSchema>;

export const CancellationStepSchema = z.strictObject({
  from: z.string(),
  // null when the step runs until check-in with no end date from the partner.
  to: z.string().nullable(),
  fee: MoneySchema,
});
export type CancellationStep = z.infer<typeof CancellationStepSchema>;

export const OfferSchema = z.strictObject({
  id: z.string().min(1),
  total: MoneySchema,
  tax: MoneySchema.nullable(),
  refundable: z.boolean(),
  freeCancellation: z.boolean(),
  freeCancellationDeadline: z.string().nullable(),
  cancellations: z.array(CancellationStepSchema),
  valueAdds: z.array(z.string()),
  rooms: z.array(OfferRoomSchema),
});
export type Offer = z.infer<typeof OfferSchema>;

export const RoomsResponseSchema = z.strictObject({
  offers: z.array(OfferSchema),
  boardLabels: z.record(z.string(), z.string()),
});
export type RoomsResponse = z.infer<typeof RoomsResponseSchema>;
