import type { SQSEvent, SQSBatchResponse } from "aws-lambda";
import { transition } from "../domain.js";
import type { BookingStore, SupplierClient } from "../ports.js";

/**
 * SQS consumer — the confirm step.
 *
 * SQS is at-least-once, so this handler is idempotent: a booking that is
 * already past `pending` is acknowledged, not re-processed. Failures are
 * reported per message (partial batch response) so one bad booking doesn't
 * requeue the whole batch.
 */
export function makeProcessBookingHandler(deps: {
  store: BookingStore;
  supplier: SupplierClient;
}) {
  return async (event: SQSEvent): Promise<SQSBatchResponse> => {
    const failures: { itemIdentifier: string }[] = [];

    for (const record of event.Records) {
      try {
        const message = JSON.parse(record.body) as { bookingId?: string };
        if (!message.bookingId) continue; // malformed: drop, don't retry forever

        const booking = await deps.store.get(message.bookingId);
        if (!booking) continue; // unknown id: nothing to do
        if (booking.state !== "pending") continue; // idempotent replay

        const result = await deps.supplier.confirm({
          bookingId: booking.id,
          productType: booking.productType,
          productRef: booking.productRef,
        });

        if (result.ok) {
          booking.state = transition(booking.state, "confirmed");
        } else {
          booking.state = transition(booking.state, "failed");
          booking.failureReason = result.reason;
        }
        booking.updatedAt = new Date().toISOString();
        await deps.store.update(booking);
      } catch {
        // Transient error (supplier timeout, throttling): retry this message
        // only. After maxReceiveCount the queue moves it to the DLQ.
        failures.push({ itemIdentifier: record.messageId });
      }
    }

    return { batchItemFailures: failures };
  };
}
