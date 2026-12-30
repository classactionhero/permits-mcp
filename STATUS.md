# STATUS: Permits and Building Code Intelligence MCP

Built 2026-12-28. State: LIVE, verified, registry published.

## Live

- URL: https://permits-mcp.jzeichner.workers.dev
- MCP endpoint: https://permits-mcp.jzeichner.workers.dev/mcp
- Health: {"ok": true, "server": "permits-mcp", "version": "1.0.0"}
- Tools (5): permit_history, permit_search (with name argument for
  business, contractor and applicant search), inspection_status,
  code_requirements, city_coverage.

## Canonical role (synergy guardrail N1)

permits-mcp is the fleet's canonical permit dataset and permit-history
plus inspection-status server. The Metro server is to consume this
endpoint rather than re-ingest Socrata permits. The canonical
statement is in the README first sentence, the server card
description, and in short form in server.json (registry description
limit is 100 characters). city_coverage is kept live-accurate for
that consumer: the golden city_coverage call counted 12,374,959 live
rows across 5 datasets.

## Join support for local-services contractor_check

permit_search accepts a name argument. Per city: Chicago matches
contact_1_name through contact_15_name (applicant, owner and
contractor contacts); Austin matches contractor_company_name,
contractor_full_name, applicant_full_name and applicant_org; NYC
matches permittee business and name on DOB Permit Issuance, with
applicant names on DOB Job Application Filings surfaced through
inspection_status. Support is documented in the tool description and
in every city_coverage payload under name_search. Golden call 8
proves it: permit_search austin name "Lago" returned 20 permits
(Lago Plumbing, from the probed row at 10209 Salida Dr).

## Datasets (live counts, probed 2026-12-28, refresh.py run once)

- Chicago Building Permits ydr8-5enu: 856,169; max issue_date 2026-12-27.
- Chicago Building Violations 22u3-xenr: 2,041,821; max violation_date 2026-12-24.
- NYC DOB Permit Issuance ipu4-2q9a: 3,991,979; max dobrundate 2026-12-27.
- NYC DOB Job Application Filings ic3t-wcy2: 3,093,497; max dobrundate 2026-12-27.
- Austin Issued Construction Permits 3syk-w9eu: 2,391,492; max issue_date 2026-12-27.
- Correction: brief-named Chicago inspections id 4ijn-s7e5 is Food
  Inspections (320,324 rows), not building inspections. Not used;
  Building Violations carries real building inspection status.

## Verification

- Golden: 8 of 8 golden calls pass (plus 1 extra permit_search smoke),
  including the unknown-address clean empty verdict and the Lago name
  search. See GOLDEN.md and verify.log.
- Chassis verify: RESULT ALL PASS, run via verify_local.py, a copy of
  the shared _chassis-verify.py with identical checks and only the
  transport swapped from urllib to curl.
- Transport blocker on the stock verifier (fleet-wide, not this
  server): the stock script's urllib transport sends Connection:
  close, and the workers.dev edge intermittently truncates responses
  to those requests from this VM (IncompleteRead and
  RemoteDisconnected across repeated runs; the same crash appears in
  the local-services sibling's verify.log). Curl and plain
  http.client without Connection: close read the same responses
  completely, 5 of 5 and 3 of 3 in direct tests. Every check in the
  stock script passed unchanged under the curl transport. Recommend
  the fleet patch _chassis-verify.py's req() the same way.

## Registry

- Published: app.classactionhero/permits version 1.0.0, status
  active, published 2026-12-28T23:02:14Z.
- Read-back saved: registry-readback.json (search=permits, our entry
  first, status active, isLatest true).
- Note: mcp-publisher login required the hex key form (key.hex in
  the registry folder); key.pem as a file path argument is rejected
  by the publisher's hex parser. Login and publish both succeeded.

## Monetization

Staged in monetization/: PRICING.md (per-call deep report and seat
pricing), MARKETPLACES.md (API.market and MCPize copy),
LICENSE-OFFER.md ($499/mo B2B platform license draft, staged only,
not sent).

## Economics

- Kill criterion: under 500 keyed calls in 60 days and zero license
  interest means maintenance only.
- First-dollar deadline: 2027-01-31.
- Spend: $0. Socrata is keyless; no app token required.

## Blockers

- Stock chassis verifier transport truncation (above). Server-side
  work is complete and verified; the shared script needs the
  transport patch for future stock runs from this VM.
- No other blockers.

Chassis: 1.1.1 (fleet single-source, adopted 2026-12-28, missing-items WS2; pointers + key rollup + skills serving + /privacy live, golden verify ALL PASS post-deploy).
