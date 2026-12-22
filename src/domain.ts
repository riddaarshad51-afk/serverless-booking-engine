import { z } from "zod";

/**
 * Booking lifecycle. Every state change goes through transition(), so an
 * illegal jump (e.g. cancelled → confirmed) is a thrown error, not a silent
 * data corruption.
 */
export const BOOKING_STATES = [
  "pending",
  "confirmed",
  "failed",
  "cancelled",
] as const;

export type BookingState = (typeof BOOKING_STATES)[number];

const ALLOWED: Record<BookingState, BookingState[]> = {
  pending: ["confirmed", "failed", "cancelled"],
  confirmed: ["cancelled"],
  failed: [],
  cancelled: [],
};

export class IllegalTransitionError extends Error {
  constructor(from: BookingState, to: BookingState) {
    super(`Illegal booking transition: ${from} → ${to}`);
  }
}

export function transition(from: BookingState, to: BookingState): BookingState {
  if (!ALLOWED[from].includes(to)) throw new IllegalTransitionError(from, to);
  return to;
}

export const CreateBookingRequest = z.object({
  productType: z.enum(["flight", "hotel", "car_rental"]),
  productRef: z.string().min(1).max(200),
  customerEmail: z.string().email(),
  amount: z.number().positive(),
  currency: z.string().length(3),
  idempotencyKey: z.string().min(8).max(128),
});

export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

export interface Booking {
  id: string;
  state: BookingState;
  productType: string;
  productRef: string;
  customerEmail: string;
  amount: number;
  currency: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  failureReason?: string;
}

export interface BookingRequestedEvent {
  type: "booking.requested";
  bookingId: string;
  productType: string;
  productRef: string;
}
