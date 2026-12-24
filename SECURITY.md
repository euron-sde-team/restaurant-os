# Security Policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.0.x   | Yes       |

## Reporting a vulnerability

Report privately. Do not open a public issue for a security problem.

Email **security@euron.one** with:

- What you found, and the file or endpoint involved.
- Steps to reproduce it.
- The impact in your assessment.

We acknowledge reports within 48 hours, confirm and fix, and credit the reporter in the release
notes unless they ask not to be named.

## Scope

RestaurantOS ships as a single Node process with a file-backed store, designed for self-hosting.
The demo seed credentials (`admin@restaurantos.local`, `owner@tandoori.local`) are published in
the README and in the login screen. They are demo accounts only; rotate or remove them before any
real deployment.

## What the code does today

- Passwords are hashed with scrypt. Session tokens are HMAC-signed and expire.
- All tenant data is scoped to the caller's tenant. Cross-tenant access answers 404.
- The payment gateway is a deterministic HMAC-signed mock with no network access. Production
  adapters must keep the same signature-verification and idempotency rules.
- Webhook and payment callbacks are signature-verified before they mutate state.
- Requests are capped at 1 MB and answers use one error envelope.

## What is not in scope

- Hardening a publicly exposed instance. Do not expose a self-hosted instance to the internet
  without a reverse proxy, TLS and access controls in front of it.
- The `data/` file itself. It is a local store for development; use a real database before
  production traffic.
