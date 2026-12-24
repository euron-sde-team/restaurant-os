# Contributing

Thanks for helping improve RestaurantOS.

## Ground rules

- Open an issue first for anything larger than a bug fix or a docs tweak.
- One concern per pull request.
- Security issues go through private reporting, never a public issue. See [SECURITY.md](SECURITY.md).
- By contributing you agree your work is released under the [MIT License](LICENSE).

## Development setup

Node.js 18 or newer. There are no dependencies to install.

```bash
git clone https://github.com/euron-sde-team/restaurant-os.git
cd restaurant-os
make seed
make start          # http://localhost:3000
```

## Before you open a pull request

```bash
make test           # the full node:test suite
make sanitize       # credentials, cloud ids, em/en dashes
```

## Conventions

- **Zero dependencies.** `node:http` only. Do not add a package without opening an issue first.
- **One `createOrder()` path.** Online, POS, QR, phone and waiter orders all go through it. The
  server re-prices from current menu state and never trusts client-submitted totals.
- **Money is integer paise.** No floats anywhere in pricing, taxes, or the ledgers.
- **State machines are independent.** Commercial, payment, kitchen and delivery each advance on
  their own rules. Kitchen progress must always be able to move the commercial machine forward.
- **Ledgers are append-only.** Stock and finance history is recorded by posting new entries,
  never by editing old ones. Order-completion hooks are idempotent.
- **Tenant scoping is structural.** Scoped lookups are built from the caller's tenant; access
  outside it answers 404, never a leak.
- **Every test asserts HTTP status.** A rejected call must never pass silently.
- No em dash or en dash characters anywhere (checked by `make sanitize`).

## Commit messages

Imperative, with an optional scope, for example `kds: advance the order when tickets are ready`.

## Decisions

Significant decisions live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Update it in the same
pull request when behaviour changes.
