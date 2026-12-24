# RestaurantOS: Architecture

## One system, eight interfaces
Super Admin, restaurant admin, customer, POS, kitchen (KDS), delivery,
waiters and waitress roles all share one backend and **one order engine**:
`createOrder()` in `src/modules/orders/orders.js` is the only way an order
is created. Online, POS, QR-table, phone, waiter and marketplace orders all
flow through it, so pricing, tax, payment and kitchen routing cannot drift.

## Money
Integer paise only, everywhere. `src/money.js` is the single arithmetic
module; rounding is half-up at tax/discount boundaries; bill splits sum
exactly to the order total. Client totals are never trusted: the server
re-prices every order from the current menu.

## State
Four independent state machines (`src/modules/orders/state-machines.js`):
commercial, payment, kitchen, delivery. An order can be `PREPARING` in the
kitchen while still `CONFIRMED` commercially. Illegal transitions are
rejected with a 400 listing the allowed next states.

## Tenancy & security
Tenant context comes only from a verified HMAC token. Every record lookup
goes through `auth.owned()`, which returns 404 (not 403) for records of
another tenant. Passwords use scrypt; roles map to a permission matrix in
`src/modules/auth/permissions.js`; audit entries are written on
tenant/plan changes.

## Persistence seam
`JsonStore` (`src/store/store.js`) is the only persistence touchpoint.
Collections are `tenantId`-first, so moving to Postgres/Prisma means
replacing one class, no module changes. Production target: Node 20 +
Postgres + Prisma, same module boundaries, same API surface.

## Finance
Append-only ledger. Order completion posts a REVENUE entry (idempotent
per order via the `ledger:<orderId>` key); expenses post negative entries.
GST invoices are snapshots of the order's frozen prices, grouped by HSN
code (default 996332) with CGST/SGST split.

## Inventory
Stock is an append-only movement ledger; balances are derived. Recipes
deduct on order acceptance, idempotently per order. Purchase-order
receipt posts movements. Stock is never hand-edited.

## Payments
Default gateway is a deterministic HMAC-signed mock (no network). Webhooks
are signature-verified and idempotent (same idempotency key = no-op).
Refunds are new immutable transactions, never edits. A real gateway
implements the same interface in `src/modules/orders/payments.js`.

## Events
An outbox (`events` collection) records domain events as they happen and
`publishPending()` dispatches pending ones. The hook for the M6/M7 ledger,
inventory and loyalty logic hangs off.
