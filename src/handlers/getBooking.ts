import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { BookingStore } from "../ports.js";

/** GET /bookings/{id} — clients poll this instead of waiting on a spinner. */
export function makeGetBookingHandler(deps: { store: BookingStore }) {
  return async (
    event: Pick<APIGatewayProxyEventV2, "pathParameters">
  ): Promise<APIGatewayProxyResultV2> => {
    const id = event.pathParameters?.id;
    if (!id) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Missing booking id" }),
      };
    }
    const booking = await deps.store.get(id);
    if (!booking) {
      return {
        statusCode: 404,
        body: JSON.stringify({ error: "Booking not found" }),
      };
    }
    const { idempotencyKey: _omit, ...publicBooking } = booking;
    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(publicBooking),
    };
  };
}
