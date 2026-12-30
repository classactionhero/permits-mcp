# GOLDEN: Permits and Building Code Intelligence

Golden queries defined BEFORE the build, from real rows fetched in
preflight on 2026-12-28. calls.json encodes exactly these calls for
the chassis verifier.

1. Chicago permit history, real address with permits
   Tool: permit_history, city chicago, address "1350 N Wells St"
   Evidence: Socrata row permit B200516409 (and B200516405), issued
   2026-12-27, status ACTIVE, milestone INSPECTIONS, reported cost
   25000, at 1350 N WELLS ST.
   Expected: verdict with count at least 1, most recent 2026-12-27.

2. NYC permit history, real address with permits
   Tool: permit_history, city nyc, address "110 East 131 Street"
   Evidence: Socrata DOB Permit Issuance row, house 110, street
   EAST 131 STREET, MANHATTAN, job 102945510.
   Expected: verdict with count at least 1.

3. Austin permit history, real address with permits
   Tool: permit_history, city austin, address "10209 Salida Dr"
   Evidence: permit 2026-124271 PP, Plumbing Permit, issued
   2026-12-27, status Active, contractor Lago Plumbing.
   Expected: verdict with count at least 1, newest a plumbing permit.

4. Inspection status lookup, Chicago
   Tool: inspection_status, city chicago, address "1445 W Taylor St"
   Evidence: Building Violations row, violation_date 2026-12-24,
   inspection_status FAILED, inspection_category COMPLAINT,
   violation CN197049 OPEN at 1445 W TAYLOR ST.
   Expected: records with inspection_status FAILED present.

5. Code requirements question
   Tool: code_requirements, city chicago, project_type deck
   Expected: curated summary sourced to the official Chicago porch
   and deck Express Permit page, with the legal framing line in the
   payload: Verify with the city before filing. This is general
   information, not legal advice.

6. Unknown address case
   Tool: permit_history, city austin, address "99999 Zzyzx Nonexistent Ln"
   Expected: clean empty verdict, count_returned 0, no error. The tool
   returns a normal data result stating no permit records were found.

7. Bonus coverage check
   Tool: city_coverage, no arguments
   Expected: live counts for all 5 datasets across Chicago, NYC and
   Austin, total in the millions.

8. Business name search, Austin contractor (added for fleet join support)
   Tool: permit_search, city austin, name "Lago"
   Evidence: probed Austin row at 10209 SALIDA DR lists contractor
   company Lago Plumbing on permit 2026-124271 PP.
   Expected: at least 1 permit returned with contractor Lago Plumbing.
   Per-city name support: Chicago matches contact name fields
   (applicant and contractor contacts), Austin matches contractor
   company, contractor name, applicant name and organization, NYC
   matches permittee business and name on the permit issuance record.
