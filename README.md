<p align="center">
  <img src="docs/assets/banner.svg" alt="RestaurantOS: multi-tenant restaurant operating system, one order engine for POS, kitchen, delivery and finance" width="100%">
</p>

<p align="center">
  <img alt="Open source" src="https://img.shields.io/badge/open_source-%E2%9D%A4-818cf8?style=flat">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat"></a>
  <img alt="Node.js 18" src="https://img.shields.io/badge/Node.js-18-339933?style=flat&logo=nodedotjs&logoColor=white">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-0-34d399?style=flat">
  <img alt="Tests" src="https://img.shields.io/badge/tests-30%20passing-34d399?style=flat">
</p>

<p align="center">
  <a href="https://github.com/euron-sde-team/restaurant-os/stargazers"><img alt="Star this repo" src="https://img.shields.io/github/stars/euron-sde-team/restaurant-os?style=social&label=Star%20this%20repo"></a>
  <a href="https://github.com/euron-sde-team/restaurant-os/fork"><img alt="Fork" src="https://img.shields.io/github/forks/euron-sde-team/restaurant-os?style=social&label=Fork"></a>
  <a href="https://github.com/euron-sde-team/restaurant-os/watchers"><img alt="Watch" src="https://img.shields.io/github/watchers/euron-sde-team/restaurant-os?style=social&label=Watch"></a>
  <br>
  <a href="https://github.com/euron-sde-team/restaurant-os/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/euron-sde-team/restaurant-os?style=flat&color=818cf8"></a>
  <a href="https://github.com/euron-sde-team/restaurant-os/pulls"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-34d399?style=flat"></a>
  <a href="https://github.com/euron-sde-team/restaurant-os/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/euron-sde-team/restaurant-os?style=flat&color=8b95a8"></a>
  <img alt="Runs locally with no external services" src="https://img.shields.io/badge/runs_locally-no_external_services_needed-0b0d1a?style=flat">
  <br>
  <a href="#built-by-the-team-behind-euron"><img alt="Built by the team behind Euron" src="https://img.shields.io/badge/built_by-Euron-4f46e5?style=flat"></a>
  <a href="#built-with-euron-code"><img alt="Built with Euron Code" src="https://img.shields.io/badge/built_with-Euron%20Code-4f46e5?style=flat"></a>
</p>

<p align="center">
  <b><a href="#-quickstart">Quickstart</a></b> ·
  <b><a href="#-architecture">Architecture</a></b> ·
  <b><a href="#-explore-the-repository">Explore the repo</a></b> ·
  <b><a href="#-api">API</a></b> ·
  <b><a href="#-security-model">Security</a></b> ·
  <b><a href="#-testing">Testing</a></b> ·
  <b><a href="#-documentation">Docs</a></b>
</p>

**RestaurantOS** is an open-source, MIT-licensed, multi-tenant restaurant operating system,
part of the open-source initiative of **ENGAGESPHERE TECHNOLOGY PRIVATE LIMITED**. One
zero-dependency Node process runs the whole operation: Super Admin platform, restaurant
admin, customers, POS, kitchen (KDS), delivery and waiters, all on a single unified order
engine.

- **One order path.** Online, POS, QR, phone and waiter orders all go through a single
  `createOrder()`. The server re-prices from current menu state; client-submitted totals are
  never trusted.
- **Four independent state machines.** Commercial, payment, kitchen and delivery advance on
  their own rules, and kitchen progress can always move the commercial machine forward, so an
  order always ends up READY.
- **Money in integer paise.** No floats anywhere in pricing, GST, discounts or the ledgers.
- **Append-only ledgers.** Stock and finance history is posted, never edited. Completion
  hooks are idempotent, so a sale reaches the ledger exactly once.

> [!IMPORTANT]
> This is release 1.0.0. It is a self-hosted single-process system with a file-backed store,
> designed for local and demo use. Read [Known limitations](#known-limitations) before putting
> it on real production traffic.

<h3 align="center">Built by the team behind Euron</h3>

<p align="center">RestaurantOS comes from the people who build these platforms. If you like how this repository is built, come and see what we build with it.</p>

<h3 align="center" id="built-with-euron-code">Built with Euron Code</h3>

<p align="center">RestaurantOS was created by <b>Euron Code</b>, Euron's AI coding agent for building real software.
The app, API, tests and this documentation were written with Euron Code, and the credit is kept
deliberately visible: we build with it and we say so.</p>

<p align="center">
  <a href="https://euron.one"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/euron-dark.svg"><img src="docs/assets/brand/euron-light.svg" alt="Euron: learn the latest technologies from industry experts. Visit euron.one" width="31%"></picture></a>
  <a href="https://euronsystems.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/euron-systems-dark.svg"><img src="docs/assets/brand/euron-systems-light.svg" alt="Euron Systems: the SaaS platform for educators and creators. Visit euronsystems.com" width="31%"></picture></a>
  <a href="https://alphaeuron.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/alpha-euron-dark.svg"><img src="docs/assets/brand/alpha-euron-light.svg" alt="Alpha Euron: where school kids grow creativity and tech skills with AI. Visit alphaeuron.com" width="31%"></picture></a>
</p>

<p align="center">
  <a href="https://www.instagram.com/euron_official"><img src="https://img.shields.io/badge/Instagram-E4405F?style=flat-square&logo=instagram&logoColor=white" alt="Instagram"></a>
  <a href="https://www.linkedin.com/company/euronone/posts/"><img src="https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white" alt="LinkedIn"></a>
  <a href="https://x.com/euron712"><img src="https://img.shields.io/badge/X-000000?style=flat-square&logo=x&logoColor=white" alt="X"></a>
  <a href="https://www.youtube.com/@Euron-official"><img src="https://img.shields.io/badge/YouTube-FF0000?style=flat-square&logo=youtube&logoColor=white" alt="YouTube"></a>
  <a href="https://whatsapp.com/channel/0029VaeeJwq9RZAfPW9P2l07"><img src="https://img.shields.io/badge/WhatsApp_channel-25D366?style=flat-square&logo=whatsapp&logoColor=white" alt="WhatsApp channel"></a>
</p>

---

## 📚 Table of contents

- [Why RestaurantOS](#-why-restaurantos)
- [At a glance](#-at-a-glance)
- [Screenshots](#️-screenshots)
- [Features](#-features)
- [Architecture](#️-architecture)
- [Tech stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Quickstart](#-quickstart)
- [Explore the repository](#-explore-the-repository)
- [API](#-api)
- [Configuration](#️-configuration)
- [Security model](#-security-model)
- [Testing](#-testing)
- [Documentation](#-documentation)
- [Roadmap](#️-roadmap)
- [FAQ](#-faq)
- [Contributing, security and license](#-contributing-security-and-license)

## 💡 Why RestaurantOS

Most restaurant software is a POS, or a delivery dashboard, or a menu page. The parts that
matter, inventory, kitchen timing, GST invoicing and revenue, live in five disconnected
systems and drift apart. RestaurantOS puts every channel on one order engine: an order placed
at the table or online takes exactly the same path, server-side pricing, state machines,
kitchen routing and payment handling, so nothing can drift.

| Problem | What RestaurantOS does |
| --- | --- |
| Client totals disagree with the menu | Every order is re-priced from current menu state. A stale or tampered total is rejected, never stored. |
| Kitchen marks ready, order stays stuck | Ticket creation and readiness advance the commercial machine, so the order always reaches READY. |
| Stock is hand-edited after the fact | An append-only movement ledger records every change; recipes deduct automatically on completion. |
| Revenue is counted twice on retry | Order-completion hooks are idempotent and guarded by the ledger. A sale posts exactly once. |
| Tenants see each other's data | Every lookup is built from the caller's tenant. Cross-tenant access answers 404, never a leak. |

## 📊 At a glance

| | |
| --- | --- |
| **Tenancy** | Super Admin platform with plans, tenants and audit log. 11 roles, tenant-scoped RBAC. |
| **Order engine** | One `createOrder()` for online, POS, QR, phone and waiter orders. Four state machines. |
| **Money** | Integer paise everywhere. GST grouped by rate. Discounts with coupon codes. |
| **Payments** | Deterministic HMAC-signed mock gateway, verified and idempotent webhooks. No network. |
| **Kitchen** | Station-based tickets with elapsed timers; progress drives the order to READY. |
| **Store** | Single-file JSON store with atomic writes. In-memory mode for tests. |
| **Dependencies** | Zero. `node:http` and the standard library only. |
| **Tests** | 30 passing, every request asserting HTTP status. |
| **License** | MIT |

## 🖼️ Screenshots

The screenshots below were captured from the real app in a headless browser against the
seeded demo data.

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/dashboard.png" alt="Dashboard"><br><sub><b>Dashboard.</b> Orders, revenue, tables and best sellers for the tenant.</sub></td>
    <td width="50%"><img src="docs/assets/screenshots/menu.png" alt="Menu and ordering"><br><sub><b>Menu.</b> Categories, veg filter, cart and server-priced checkout.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshots/pos.png" alt="POS"><br><sub><b>POS.</b> Shifts, cart, split bills and recent orders.</sub></td>
    <td><img src="docs/assets/screenshots/kitchen.png" alt="Kitchen display"><br><sub><b>Kitchen display.</b> Station tickets with live elapsed timers.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshots/delivery.png" alt="Delivery"><br><sub><b>Delivery.</b> Drivers, unassigned orders and delivery state.</sub></td>
    <td><img src="docs/assets/screenshots/finance.png" alt="Finance"><br><sub><b>Finance.</b> P&amp;L, ledger, channel mix and best sellers.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshots/order-detail.png" alt="Order detail"><br><sub><b>Order detail.</b> Lines, taxes, payment and kitchen state in one drawer.</sub></td>
    <td></td>
  </tr>
</table>

## ✨ Features

<table>
<tr>
<td valign="top" width="50%">

#### 🏢 Platform
- Super Admin: plans, tenants, owner and membership creation, tenant suspension.
- Audit log over platform actions.
- 11-role RBAC, enforced per route. Cross-tenant access returns 404.

</td>
<td valign="top" width="50%">

#### 🧾 Menu and pricing
- Branches, categories, items with variants and availability.
- Stateless cart pricing with discounts, taxes and coupons, in integer paise.
- Menu availability changes re-price the next order, never past ones.

</td>
</tr>
<tr>
<td valign="top">

#### 📦 Unified OMS
- Four independent state machines: commercial, payment, kitchen, delivery.
- Kitchen progress advances the commercial machine to READY.
- Signature-verified, idempotent webhooks and an outbox.

</td>
<td valign="top">

#### 🍳 POS and kitchen
- Shifts, split bills, partial payments, bill and invoice.
- Station-based KDS tickets with elapsed timers and auto-refresh.
- Tables and reservations with QR ordering.

</td>
</tr>
<tr>
<td valign="top">

#### 📦 Inventory and procurement
- Append-only stock movement ledger.
- Recipe deduction on order completion.
- Suppliers, purchase orders, goods receipt that posts movements.

</td>
<td valign="top">

#### 🚚 Delivery and workforce
- Drivers, assignment, delivery state machine.
- Workforce roles and shift records.

</td>
</tr>
<tr>
<td valign="top">

#### 💰 Finance and CRM
- Append-only finance ledger, P&amp;L, GST invoices grouped by rate.
- Analytics: overview, best sellers, channel mix, hourly volume.
- Customers, loyalty points and coupon codes.

</td>
<td valign="top">

#### 🔌 API and UI
- REST API with one error envelope and paginated lists.
- OpenAPI document generated from the route table.
- Single-file web UI served from `web/index.html`.

</td>
</tr>
</table>

## 🏗️ Architecture

One Node process serves the API and the single-file web UI. `JsonStore` is the single
persistence seam: every module reads and writes through it, so swapping it for a real
database changes one class and no module. Orders enter through one `createOrder()` path and
complete through idempotent hooks that post inventory movements and ledger entries exactly
once.

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 🧰 Tech stack

| Layer | Choice |
| --- | --- |
| Server | Node.js 18+, CommonJS, `node:http`, zero dependencies |
| Tests | `node:test`, in-memory store, no network, no sleeps |
| Persistence | Single-file JSON with atomic writes |
| Web UI | Single-file HTML, CSS and JavaScript in `web/index.html` |
| Auth | scrypt password hashing, HMAC-signed session tokens |
| Payments | Deterministic HMAC-signed mock gateway with verified webhooks |

## 📋 Prerequisites

Node.js 18 or newer and `make`. There is nothing to install: no package manager step, no
database, no external service.

## 🚀 Quickstart

```bash
git clone https://github.com/euron-sde-team/restaurant-os.git
cd restaurant-os
make seed
make start          # http://localhost:3000
```

Sign in with the seeded demo accounts:

| Account | Email | Password | Role |
| --- | --- | --- | --- |
| Super Admin | `admin@restaurantos.local` | `SuperAdmin123!` | Platform Super Admin |
| Restaurant owner | `owner@tandoori.local` | `OwnerPass123!` | Tandoori Nights owner |

`npm start` and `npm run seed` do the same without make.

> [!WARNING]
> The seed credentials are published demo accounts. Rotate or remove them before any real
> deployment.

## 🔎 Explore the repository

```
src/                Server, router, store, money and the modules
  modules/         Platform, auth, menu, orders, operations, business, finance
  http/            HTTP server and request handling
web/                Single-file web UI (web/index.html) and favicon
scripts/            Seed data, OpenAPI generation, sanitization check
test/               node:test suites, one per module area
docs/               Architecture, OpenAPI output and screenshots
.github/workflows/  CI: tests plus sanitization
```

## 🔌 API

Sign in, then send the returned token as a bearer token. The full contract is generated from
the route table:

```bash
npm run docs:api   # docs/openapi.json
```

List endpoints paginate with `?page=` and `?perPage=` and answer `{ items, pagination }`
(default page 1, perPage 20, clamped to 100). Errors have one shape:
`{ "error": { "code", "message", "details" } }`.

```bash
TOKEN=$(curl -s http://localhost:3000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"owner@tandoori.local","password":"OwnerPass123!"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).token))")
curl -s "http://localhost:3000/api/v1/orders?page=1&perPage=20" -H "authorization: Bearer $TOKEN"
```

## ⚙️ Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Listen port |
| `RESTAURANT_OS_DATA` | `data/restaurant-os.json` | Store file path |
| `RESTAURANT_OS_WEB` | `web` | Web UI directory |
| `RESTAURANT_OS_WEBHOOK_SECRET` | dev default | HMAC secret for webhook verification |
| `RESTAURANT_OS_JWT_SECRET` | dev default | Token signing secret |

## 🛡 Security model

- Passwords are hashed with scrypt. Session tokens are HMAC-signed and expire.
- All tenant data is scoped to the caller's tenant. Cross-tenant access answers 404.
- The payment gateway is a deterministic HMAC-signed mock with no network access. Webhook and
  payment callbacks are signature-verified before they mutate state.
- Requests are capped at 1 MB and answers use one error envelope.

Read [SECURITY.md](SECURITY.md) for supported versions and private reporting.

### Known limitations

- **File-backed store.** A single JSON file with atomic writes. It is a development and demo
  store; use a real database before production traffic.
- **Mock payment gateway.** No real provider is wired. Production adapters must keep the
  same signature-verification and idempotency rules.
- **No TLS in-process.** Run behind a reverse proxy with TLS before exposing an instance.
- **Single process.** No horizontal scaling. One instance serves one store file.

## 🧪 Testing

| Suite | What it covers | Tests |
| --- | --- | --- |
| `skeleton.test.js` | Health, error envelope, bad JSON, money rounding, store round-trip | 5 |
| `auth-tenancy.test.js` | Login, roles, tenant suspension, cross-tenant 404 | 3 |
| `menu.test.js` | Branches, categories, items, availability, cart pricing | 4 |
| `orders.test.js` | One `createOrder()` path, state machines, refunds | 3 |
| `operations.test.js` | POS shifts, KDS tickets, tables, kitchen-driven READY | 5 |
| `business.test.js` | Inventory, procurement, delivery | 4 |
| `finance.test.js` | Ledger, P&amp;L, GST invoices, analytics, loyalty | 4 |
| `e2e-journey.test.js` | Full journey from order to ledger revenue | 1 |
| `lists.test.js` | Every paginated list endpoint, with and without `?page=&perPage=` | 2 |

Every test asserts the HTTP status of every request, runs against the in-memory store, and
uses no network and no sleeps.

```bash
make test
```

## 📖 Documentation

| Topic | File |
| --- | --- |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| API reference | [docs/openapi.json](docs/openapi.json) (generated by `npm run docs:api`) |
| Contributing | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Security policy | [SECURITY.md](SECURITY.md) |
| Changelog | [CHANGELOG.md](CHANGELOG.md) |

## 🗺️ Roadmap

Not built in 1.0.0:

- A real database behind the `JsonStore` seam
- Real payment provider adapters behind the mock gateway interface
- Multi-instance deployment

Have an idea? [Open a feature request](https://github.com/euron-sde-team/restaurant-os/issues/new).

## ❓ FAQ

<details>
<summary><b>Do I need a database or any external service?</b></summary>

No. Node 18+ is the only requirement. Data lives in one JSON file with atomic writes, and the
payment gateway is a deterministic mock with no network access.
</details>

<details>
<summary><b>Can the kitchen mark tickets ready before the order is confirmed?</b></summary>

Yes, and the order still ends up READY. Ticket creation and readiness advance the commercial
state machine through its legal one-step transitions, so the POS, kitchen and ledger always
agree.
</details>

<details>
<summary><b>Why is money stored in paise?</b></summary>

Integer paise keep rounding exact. Every price, tax, discount and ledger entry is an integer,
with one documented half-up rounding rule.
</details>

## 🤝 Contributing, security and license

Contributions are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Report security issues privately as described in
[SECURITY.md](SECURITY.md).

Released under the [MIT License](LICENSE). Copyright (c) 2026 ENGAGESPHERE TECHNOLOGY PRIVATE
LIMITED and the RestaurantOS contributors.

*Built with Euron Code.*
