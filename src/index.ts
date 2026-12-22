/**
 * Lambda entrypoints: wire the AWS adapters into the pure handlers.
 * Configuration comes from the environment (set by template.yaml).
 */
import { makeCreateBookingHandler } from "./handlers/createBooking.js";
import { makeGetBookingHandler } from "./handlers/getBooking.js";
import { makeProcessBookingHandler } from "./handlers/processBooking.js";
import { makeDynamoBookingStore } from "./adapters/dynamo.js";
import { makeSqsPublisher } from "./adapters/sqs.js";
import type { SupplierClient } from "./ports.js";

const store = makeDynamoBookingStore(process.env.TABLE_NAME ?? "bookings");
const events = makeSqsPublisher(process.env.QUEUE_URL ?? "");

/**
 * Demo supplier: confirms everything after a short delay. In production
 * this is where the GDS / hotel / rental supplier adapter goes.
 */
const supplier: SupplierClient = {
  async confirm() {
    await new Promise((r) => setTimeout(r, 50));
    return { ok: true };
  },
};

export const createBooking = makeCreateBookingHandler({ store, events });
export const getBooking = makeGetBookingHandler({ store });
export const processBooking = makeProcessBookingHandler({ store, supplier });
