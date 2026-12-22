import type { Booking, BookingRequestedEvent } from "../src/domain.js";
import type { BookingStore, EventPublisher, SupplierClient } from "../src/ports.js";

export function makeInMemoryStore(): BookingStore & {
  byId: Map<string, Booking>;
} {
  const byId = new Map<string, Booking>();
  const byKey = new Map<string, string>();

  return {
    byId,
    async createUnlessExists(booking: Booking) {
      const existingId = byKey.get(booking.idempotencyKey);
      if (existingId) {
        return { booking: byId.get(existingId)!, created: false };
      }
      byKey.set(booking.idempotencyKey, booking.id);
      byId.set(booking.id, { ...booking });
      return { booking, created: true };
    },
    async get(id: string) {
      const found = byId.get(id);
      return found ? { ...found } : undefined;
    },
    async update(booking: Booking) {
      byId.set(booking.id, { ...booking });
    },
  };
}

export function makeRecordingPublisher(): EventPublisher & {
  published: BookingRequestedEvent[];
} {
  const published: BookingRequestedEvent[] = [];
  return {
    published,
    async publish(event) {
      published.push(event);
    },
  };
}

export function makeSupplier(
  behavior: "confirm" | "reject" | "timeout"
): SupplierClient & { calls: number } {
  const supplier = {
    calls: 0,
    async confirm() {
      supplier.calls++;
      if (behavior === "timeout") throw new Error("supplier timed out");
      if (behavior === "reject")
        return { ok: false as const, reason: "sold out" };
      return { ok: true as const };
    },
  };
  return supplier;
}
