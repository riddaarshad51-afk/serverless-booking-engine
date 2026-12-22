import { describe, expect, it } from "vitest";
import type { SQSEvent } from "aws-lambda";
import { makeCreateBookingHandler } from "../src/handlers/createBooking.js";
import { makeGetBookingHandler } from "../src/handlers/getBooking.js";
import { makeProcessBookingHandler } from "../src/handlers/processBooking.js";
import { IllegalTransitionError, transition } from "../src/domain.js";
import {
  makeInMemoryStore,
  makeRecordingPublisher,
  makeSupplier,
} from "./fakes.js";

const VALID_BODY = {
  productType: "flight",
  productRef: "DXB-LHE-2030-06-01",
  customerEmail: "pat@example.com",
  amount: 420.5,
  currency: "usd",
  idempotencyKey: "idem-12345678",
};

function apiEvent(body: unknown) {
  return { body: JSON.stringify(body) };
}

function sqsEvent(bookingId: string, messageId = "m1"): SQSEvent {
  return {
    Records: [
      {
        messageId,
        body: JSON.stringify({ type: "booking.requested", bookingId }),
      } as SQSEvent["Records"][number],
    ],
  };
}

function parseResponse(res: unknown): { statusCode: number; body: any } {
  const r = res as { statusCode: number; body: string };
  return { statusCode: r.statusCode, body: JSON.parse(r.body) };
}

describe("createBooking (accept step)", () => {
  it("accepts a valid booking as pending and emits booking.requested", async () => {
    const store = makeInMemoryStore();
    const events = makeRecordingPublisher();
    const handler = makeCreateBookingHandler({ store, events });

    const { statusCode, body } = parseResponse(await handler(apiEvent(VALID_BODY)));

    expect(statusCode).toBe(202);
    expect(body.state).toBe("pending");
    expect(events.published).toHaveLength(1);
    expect(events.published[0].bookingId).toBe(body.id);
  });

  it("replays the same idempotency key without a second booking or event", async () => {
    const store = makeInMemoryStore();
    const events = makeRecordingPublisher();
    const handler = makeCreateBookingHandler({ store, events });

    const first = parseResponse(await handler(apiEvent(VALID_BODY)));
    const retry = parseResponse(await handler(apiEvent(VALID_BODY)));

    expect(retry.statusCode).toBe(200);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.body.replayed).toBe(true);
    expect(store.byId.size).toBe(1);
    expect(events.published).toHaveLength(1);
  });

  it("normalizes currency and rejects invalid input", async () => {
    const store = makeInMemoryStore();
    const events = makeRecordingPublisher();
    const handler = makeCreateBookingHandler({ store, events });

    const ok = parseResponse(await handler(apiEvent(VALID_BODY)));
    const stored = store.byId.get(ok.body.id)!;
    expect(stored.currency).toBe("USD");

    const bad = parseResponse(
      await handler(apiEvent({ ...VALID_BODY, amount: -5 }))
    );
    expect(bad.statusCode).toBe(400);
    expect(events.published).toHaveLength(1);
  });
});

describe("processBooking (confirm step)", () => {
  async function createPending() {
    const store = makeInMemoryStore();
    const events = makeRecordingPublisher();
    const create = makeCreateBookingHandler({ store, events });
    const { body } = parseResponse(await create(apiEvent(VALID_BODY)));
    return { store, bookingId: body.id as string };
  }

  it("confirms a pending booking with the supplier", async () => {
    const { store, bookingId } = await createPending();
    const supplier = makeSupplier("confirm");
    const handler = makeProcessBookingHandler({ store, supplier });

    const result = await handler(sqsEvent(bookingId));

    expect(result.batchItemFailures).toHaveLength(0);
    expect((await store.get(bookingId))!.state).toBe("confirmed");
  });

  it("marks the booking failed when the supplier rejects", async () => {
    const { store, bookingId } = await createPending();
    const handler = makeProcessBookingHandler({
      store,
      supplier: makeSupplier("reject"),
    });

    await handler(sqsEvent(bookingId));

    const booking = (await store.get(bookingId))!;
    expect(booking.state).toBe("failed");
    expect(booking.failureReason).toBe("sold out");
  });

  it("reports a transient supplier failure for per-message retry", async () => {
    const { store, bookingId } = await createPending();
    const handler = makeProcessBookingHandler({
      store,
      supplier: makeSupplier("timeout"),
    });

    const result = await handler(sqsEvent(bookingId, "msg-42"));

    expect(result.batchItemFailures).toEqual([{ itemIdentifier: "msg-42" }]);
    expect((await store.get(bookingId))!.state).toBe("pending");
  });

  it("is idempotent: a redelivered message does not hit the supplier again", async () => {
    const { store, bookingId } = await createPending();
    const supplier = makeSupplier("confirm");
    const handler = makeProcessBookingHandler({ store, supplier });

    await handler(sqsEvent(bookingId));
    await handler(sqsEvent(bookingId)); // SQS at-least-once redelivery

    expect(supplier.calls).toBe(1);
    expect((await store.get(bookingId))!.state).toBe("confirmed");
  });
});

describe("getBooking", () => {
  it("returns the booking without the idempotency key, 404 when missing", async () => {
    const store = makeInMemoryStore();
    const events = makeRecordingPublisher();
    const create = makeCreateBookingHandler({ store, events });
    const { body } = parseResponse(await create(apiEvent(VALID_BODY)));

    const get = makeGetBookingHandler({ store });
    const found = parseResponse(
      await get({ pathParameters: { id: body.id } })
    );
    expect(found.statusCode).toBe(200);
    expect(found.body.idempotencyKey).toBeUndefined();

    const missing = parseResponse(
      await get({ pathParameters: { id: "nope" } })
    );
    expect(missing.statusCode).toBe(404);
  });
});

describe("state machine", () => {
  it("allows legal transitions and rejects illegal ones", () => {
    expect(transition("pending", "confirmed")).toBe("confirmed");
    expect(transition("confirmed", "cancelled")).toBe("cancelled");
    expect(() => transition("cancelled", "confirmed")).toThrow(
      IllegalTransitionError
    );
    expect(() => transition("failed", "confirmed")).toThrow(
      IllegalTransitionError
    );
  });
});
