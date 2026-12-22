import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import type { BookingRequestedEvent } from "../domain.js";
import type { EventPublisher } from "../ports.js";

export function makeSqsPublisher(
  queueUrl: string,
  client: SQSClient = new SQSClient({})
): EventPublisher {
  return {
    async publish(event: BookingRequestedEvent) {
      await client.send(
        new SendMessageCommand({
          QueueUrl: queueUrl,
          MessageBody: JSON.stringify(event),
          MessageAttributes: {
            type: { DataType: "String", StringValue: event.type },
          },
        })
      );
    },
  };
}
