import { randomUUID } from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { CreateBookingRequest, type Booking } from "../domain.js";
import type { BookingStore, EventPublisher } from "../ports.js";

/**
 * POST /bookings — the accept step.
 *
 * Fast and idempotent: validate, persist as `pending` (unless this
 * idempotency key was already accepted), emit `booking.requested`, return
 * 202. The slow supplier work happens in the queue consumer, so API latency
 * is independent of supplier latency.
 */
export function makeCreateBookingHandler(deps: {
  store: BookingStore;
  events: EventPublisher;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());

  return async (
    event: Pick<APIGatewayProxyEventV2, "body">
  ): Promise<APIGatewayProxyResultV2> => {
    let payload: unknown;
    try {
      payload = JSON.parse(event.body ?? "");
    } catch {
      return respond(400, { error: "Body must be JSON" });
    }

    const parsed = CreateBookingRequest.safeParse(payload);
    if (!parsed.success) {
      return respond(400, {
        error: "Invalid booking request",
        details: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }

    const timestamp = now().toISOString();
    const candidate: Booking = {
      id: randomUUID(),
      state: "pending",
      productType: parsed.data.productType,
      productRef: parsed.data.productRef,
      customerEmail: parsed.data.customerEmail,
      amount: parsed.data.amount,
      currency: parsed.data.currency.toUpperCase(),
      idempotencyKey: parsed.data.idempotencyKey,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    const { booking, created } = await deps.store.createUnlessExists(candidate);

    if (created) {
      await deps.events.publish({
        type: "booking.requested",
        bookingId: booking.id,
        productType: booking.productType,
        productRef: booking.productRef,
      });
    }

    return respond(created ? 202 : 200, {
      id: booking.id,
      state: booking.state,
      replayed: !created,
    });
  };
}

function respond(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
