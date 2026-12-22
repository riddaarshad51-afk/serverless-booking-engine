import type { Booking, BookingRequestedEvent } from "./domain.js";

/**
 * Hexagonal ports. Handlers depend on these interfaces; AWS adapters
 * implement them in production, in-memory fakes implement them in tests.
 * That keeps every Lambda handler unit-testable without a single AWS call.
 */

export interface BookingStore {
  /** Atomically create unless the idempotency key already exists. */
  createUnlessExists(
    booking: Booking
  ): Promise<{ booking: Booking; created: boolean }>;
  get(id: string): Promise<Booking | undefined>;
  update(booking: Booking): Promise<void>;
}

export interface EventPublisher {
  publish(event: BookingRequestedEvent): Promise<void>;
}

/** Confirms a booking with the upstream supplier (GDS, hotel API, ...). */
export interface SupplierClient {
  confirm(args: {
    bookingId: string;
    productType: string;
    productRef: string;
  }): Promise<{ ok: true } | { ok: false; reason: string }>;
}
