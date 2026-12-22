import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { Booking } from "../domain.js";
import type { BookingStore } from "../ports.js";

/**
 * DynamoDB adapter. Idempotency is enforced by the database:
 * a conditional put on the idempotency-key item either wins the race or
 * loses it atomically — no read-then-write window.
 *
 * Single-table layout:
 *   PK = BOOKING#<id>          — the booking item
 *   PK = IDEM#<idempotencyKey> — pointer item claiming the key (GSI-free lookup)
 */
export function makeDynamoBookingStore(
  tableName: string,
  client: DynamoDBDocumentClient = DynamoDBDocumentClient.from(
    new DynamoDBClient({})
  )
): BookingStore {
  return {
    async createUnlessExists(booking: Booking) {
      try {
        await client.send(
          new PutCommand({
            TableName: tableName,
            Item: { pk: `IDEM#${booking.idempotencyKey}`, bookingId: booking.id },
            ConditionExpression: "attribute_not_exists(pk)",
          })
        );
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") {
          const pointer = await client.send(
            new GetCommand({
              TableName: tableName,
              Key: { pk: `IDEM#${booking.idempotencyKey}` },
            })
          );
          const existingId = pointer.Item?.bookingId as string | undefined;
          const existing = existingId
            ? await this.get(existingId)
            : undefined;
          if (existing) return { booking: existing, created: false };
        }
        throw err;
      }

      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: { pk: `BOOKING#${booking.id}`, ...booking },
        })
      );
      return { booking, created: true };
    },

    async get(id: string) {
      const res = await client.send(
        new GetCommand({ TableName: tableName, Key: { pk: `BOOKING#${id}` } })
      );
      if (!res.Item) return undefined;
      const { pk: _pk, ...booking } = res.Item;
      return booking as Booking;
    },

    async update(booking: Booking) {
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: { pk: `BOOKING#${booking.id}`, ...booking },
        })
      );
    },
  };
}

/** Narrow re-export so handlers can keep zero AWS imports. */
export type { QueryCommand };
