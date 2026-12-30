# Privacy — Permits and Building Code Intelligence MCP

Last updated December 28, 2026.

Operated by Class Action Hero. Contact: classactionherohq@proton.me
MCP endpoint: https://permits-mcp.jzeichner.workers.dev/mcp
Registry name: app.classactionhero/permits

## Cookies

**This server sets no cookies.** Cloudflare, which hosts the
server, may set cookies under its own policy.

## What the server receives when you call it

- **Tool-call arguments**: city, street addresses, permit numbers,
  permit types and statuses, and business, contractor, or applicant
  names for name search. Addresses and names you send are forwarded
  to the city's Socrata open-data endpoint as the query, because
  this server holds no local copy of the permit data.
- **Tool-call metadata**: per-tool and per-day call counts in
  aggregate (fleet ToolStats store, operator-only).
- **API key identifier, if you use a key.** Anonymous callers are
  limited to 25 tool calls per day per IP address. A free fleet API
  key raises the limit to 1,000 per day; send it as an
  Authorization: Bearer header. Keyed callers are counted by a
  SHA-256 hash prefix of the key; the raw key is never stored or
  logged by this server. Keys are issued at
  https://classactionhero.app/api/ .

## What the server does not do

No sale of data. No advertising or third-party trackers. Permit
records are public records; this server does not build profiles of
property owners or contractors beyond what the cities publish.
code_requirements output is general information, not legal advice.

## Retention

Aggregate per-tool, per-day counts, and per-key-hash daily limit
counters. Queries are processed at call time against the live city
datasets. Deletion or correction requests:
classactionherohq@proton.me. Corrections to permit records belong
to the publishing city.

## What this server's tools access

permit_history, permit_search, inspection_status (live Socrata
queries at call time; no local dataset copy, no D1), plus
code_requirements (curated requirements baked from official city
pages, each with a source URL) and city_coverage (live dataset
counts).

## Data sources

City open data via Socrata, queried live: Chicago Building Permits
(ydr8-5enu) and Building Violations (22u3-xenr); New York City DOB
Permit Issuance (ipu4-2q9a) and DOB Job Application Filings
(ic3t-wcy2); Austin Issued Construction Permits (3syk-w9eu). About
12.37 million rows across the five datasets at the 2026-12-28
probe; counts change daily and city_coverage returns live counts.
