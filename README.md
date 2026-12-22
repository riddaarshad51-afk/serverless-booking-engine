# Serverless Booking Engine

> **Demo project.** It has automated tests that use in-memory fakes, and it has not been deployed to AWS. It is not code from a client or employer system.

An event-driven booking pipeline on **AWS Lambda + DynamoDB + SQS**: accept fast, confirm asynchronously, and let the database — not application code — enforce idempotency.

```mermaid
flowchart LR
    C[Client] -->|POST /bookings| API[API Gateway]
    API --> CREATE[createBooking λ]
    CREATE -->|conditional put| DDB[(DynamoDB\nbookings + idempotency keys)]
    CREATE -->|booking.requested| Q[SQS]
    Q --> PROC[processBooking λ]
    PROC -->|confirm| SUP[Supplier API]
    PROC -->|pending → confirmed / failed| DDB
    Q -.->|after 5 attempts| DLQ[DLQ]
    C -->|GET /bookings/id| GET[getBooking λ] --> DDB
```

## The design decisions

- **Accept ≠ confirm.** `POST /bookings` validates, persists `pending`, emits an event and returns `202` in milliseconds. The slow supplier call happens in a queue consumer — API latency is independent of supplier latency.
- **Idempotency belongs to the database.** The accept step does a DynamoDB **conditional put** on the idempotency key: two concurrent retries can't both win. Replays return the original booking with `200`.
- **At-least-once is handled, not hoped away.** The SQS consumer skips bookings already past `pending` (redelivery-safe), reports **partial batch failures** so one bad message doesn't requeue ten good ones, and after 5 attempts a message lands in the **DLQ** for a human.
- **Explicit state machine.** `pending → confirmed | failed | cancelled` — every transition goes through one function that throws on illegal jumps.
- **Hexagonal handlers.** Lambdas depend on `BookingStore` / `EventPublisher` / `SupplierClient` interfaces. AWS adapters implement them for deployment; in-memory fakes in tests. The whole pipeline is tested **without a single AWS call**.

## Layout

```
src/
  domain.ts           state machine + request schema (Zod)
  ports.ts            BookingStore / EventPublisher / SupplierClient
  handlers/           pure Lambda handlers (no AWS imports)
  adapters/           DynamoDB + SQS implementations
  index.ts            Lambda entrypoints (wiring)
template.yaml         AWS SAM: API, table, queue + DLQ, 3 functions
test/                 pipeline tests with fakes (9 tests)
```

## Run the tests

```bash
npm install
npm test        # accept, replay, confirm, reject, retry
```

## Deploy (optional)

```bash
sam build && sam deploy --guided
```

```bash
curl -X POST "$API_URL/bookings" \
  -H "Content-Type: application/json" \
  -d '{
    "productType": "flight",
    "productRef": "DXB-LHE-2030-06-01",
    "customerEmail": "pat@example.com",
    "amount": 420.50,
    "currency": "USD",
    "idempotencyKey": "4f7c9a12-flight-1"
  }'
# → 202 {"id":"…","state":"pending"}   …then poll:
curl "$API_URL/bookings/<id>"
# → {"state":"confirmed", …}
```

## Stack

`AWS Lambda` `API Gateway` `DynamoDB` `SQS + DLQ` `AWS SAM` `TypeScript` `Zod` `Vitest` `GitHub Actions`
