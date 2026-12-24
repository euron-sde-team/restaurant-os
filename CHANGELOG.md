# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-24

### Added

- Single-file Node 18+ web UI (dashboard, menu and ordering, POS, kitchen display, delivery,
  finance) served from `web/index.html`.
- `scripts/check-sanitization.sh` and `make test`, `make sanitize`, `make seed`, `make start`.
- MIT license, CONTRIBUTING, SECURITY, code of conduct and editorconfig.

### Fixed

- Kitchen tickets marked ready no longer leave the order stuck at CREATED or CONFIRMED. Ticket
  creation and readiness advance the commercial state machine, so an order always reaches READY
  and completing it posts revenue to the finance ledger.
- Every test now asserts the HTTP status of every request, and list endpoints are covered with
  and without `?page=&perPage=`.

### Changed

- Replaced the Apache-2.0 license with MIT.
- Removed all em dash and en dash characters from the repository.
