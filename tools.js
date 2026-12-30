const FALLBACK = {
  probed_at: "2026-12-28",
  cities: {
    chicago: { permits: 856169, violations: 2041821, food_inspections_not_used: 320324 },
    nyc: { permits: 3991979, jobs: 3093497 },
    austin: { permits: 2391493 },
  },
};
const CITY_CONFIG = {
  chicago: { label: "Chicago", domain: "data.cityofchicago.org", permits_id: "ydr8-5enu", permits_name: "Building Permits", violations_id: "22u3-xenr", violations_name: "Building Violations" },
  nyc: { label: "New York City", domain: "data.cityofnewyork.us", permits_id: "ipu4-2q9a", permits_name: "DOB Permit Issuance", jobs_id: "ic3t-wcy2", jobs_name: "DOB Job Application Filings" },
  austin: { label: "Austin", domain: "data.austintexas.gov", permits_id: "3syk-w9eu", permits_name: "Issued Construction Permits" },
};
let _cache = null;
async function loadData(env) {
  if (_cache) return _cache;
  _cache = { fallback: FALLBACK, cities: CITY_CONFIG, loaded_at: new Date().toISOString() };
  return _cache;
}
function dataBlock(data) {
  const f = (data && data.fallback) || FALLBACK;
  return {
    mode: "live Socrata queries at call time; no local dataset copy",
    cities: Object.keys(CITY_CONFIG),
    note: "city_coverage fetches live counts; other tools query Socrata live per call.",
  };
}
async function dataBlockSafe(env) {
  try { return dataBlock(await loadData(env)); } catch { return dataBlock(null); }
}
async function socrata(env, domain, id, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  if (env && env.SOCRATA_APP_TOKEN) qs.set("$$app_token", env.SOCRATA_APP_TOKEN);
  const url = `https://${domain}/resource/${id}.json?${qs.toString()}`;
  const res = await fetch(url, { headers: { "User-Agent": "permits-mcp/1.0 (https://permits-mcp.jzeichner.workers.dev/mcp)", Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Socrata ${domain}/${id} HTTP ${res.status}`);
  const body = await res.json();
  if (!Array.isArray(body)) throw new Error(`Socrata ${domain}/${id} returned a non-array response`);
  return body;
}
function normCity(c) {
  const k = String(c || "").toLowerCase().trim();
  if (["chicago","chi","il"].includes(k)) return "chicago";
  if (["nyc","new york","new york city","ny","newyork"].includes(k)) return "nyc";
  if (["austin","atx","tx"].includes(k)) return "austin";
  return null;
}
function parseAddress(address) {
  const raw = String(address || "").toUpperCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  const toks = raw.split(" ").filter(Boolean);
  const house = toks.length && /^[0-9][0-9-]*$/.test(toks[0]) ? toks[0] : null;
  let idx = house ? 1 : 0;
  if (toks[idx] && ["N","S","E","W","NORTH","SOUTH","EAST","WEST"].includes(toks[idx])) idx += 1;
  const streetKey = toks[idx] || toks[0] || "";
  return { raw, house, streetKey, toks };
}
function esc(s) { return String(s).replace(/'/g, "''"); }
function contractorChicago(r) {
  for (let i = 1; i <= 15; i++) {
    const t = r[`contact_${i}_type`] || "";
    if (/GENERAL CONTRACTOR/i.test(t)) return r[`contact_${i}_name`] || null;
  }
  return null;
}

const LEGAL = "Verify with the city before filing. This is general information, not legal advice.";
const CODE_REQ = {
  chicago: { source_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/help/faq/DOB/EPP-eligible.html", deck_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/instructions/EPP/PORCH.html", projects: {
    deck: { summary: "Porch and deck repair, including like-for-like rebuilding, runs through the Chicago Express Permit Program. New single-story residential decks, stairways and ramps no more than 6 feet above ground were added to Express in December 2026. Larger, enclosed, rooftop or multi-story work needs a plan-based building permit.", source_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/instructions/EPP/PORCH.html" },
    fence: { summary: "Express Permit covers a front yard fence up to 4.5 feet tall, up to 6 feet if at least 80 percent open, and a backyard fence up to 6 feet. A fence no more than 5 feet tall that conforms to the Chicago Zoning Ordinance may not need a building permit at all. Masonry fences and fences over 6 feet need closer review.", source_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/help/faq/DOB/EPP-eligible.html" },
    water_heater: { summary: "Repairing or replacing an existing hot water heater is eligible plumbing work under the Chicago Express Permit Program, performed by a Chicago licensed plumbing contractor. New plumbing fixtures or relocated piping can change the filing path.", source_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/help/faq/DOB/EPP-eligible.html" },
    roof: { summary: "Reroofing is Express Permit eligible, and roof repair is limited to 25 percent of roof area under that path. Reroofing work must be performed by a contractor with a valid Illinois Roofing Contractor license. Work on a building with an unpermitted rooftop feature is not eligible.", source_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/help/faq/DOB/EPP-eligible.html" },
    adu: { summary: "Accessory dwelling units in Chicago are plan-based work, not Express Permit work. Expect zoning review of the lot, unit size and location, plus full building, plumbing and electrical permits before construction. Start with the city Guide to Building Permits and confirm ADU eligibility for the specific zoning district.", source_url: "https://www.chicago.gov/city/en/sites/guide-to-building-permits/home/help/faq/DOB/EPP-eligible.html" },
  }},
  nyc: { source_url: "https://www.nyc.gov/site/buildings/industry/project-requirements-registrant-deck-allowable-without-rdp.page", projects: {
    deck: { summary: "A new deck or porch in New York City needs a DOB permit. Permits are tied to work type, and aspects such as framing, foundation and electrical work must be performed by the appropriately licensed or registered trades. Some deck work can proceed without a registered design professional submitting documents for approval, within the limits DOB publishes.", source_url: "https://www.nyc.gov/site/buildings/industry/project-requirements-registrant-deck-allowable-without-rdp.page" },
    fence: { summary: "NYC DOB filing is generally required for taller fences, and construction fences and fences affecting egress or a public way have their own filing rules. Confirm height, lot line and zoning limits with DOB before building, since a fence that needs a filing also needs an approved permit before work starts.", source_url: "https://www.nyc.gov/site/buildings/industry/project-requirements-registrant-deck-allowable-without-rdp.page" },
    water_heater: { summary: "Water heater replacement in NYC is plumbing work filed by a licensed master plumber through DOB. Gas-fired units add gas piping rules and inspection requirements. Do not treat a like-for-like swap as permit-free without confirming the fuel type and venting with DOB.", source_url: "https://www.nyc.gov/site/buildings/industry/project-requirements-registrant-deck-allowable-without-rdp.page" },
    roof: { summary: "Roof work in NYC ranges from ordinary repair to a full DOB filing depending on how much of the roof system, decking and structure is replaced. Replacing roof decking or structural elements moves the job into permit territory, and the filing must address the NYC Energy Conservation Code.", source_url: "https://www.nyc.gov/site/buildings/industry/project-requirements-registrant-deck-allowable-without-rdp.page" },
    adu: { summary: "An accessory dwelling unit in NYC is a change in dwelling units and occupancy, which requires a DOB alteration filing with registered design professional documents, zoning review and a new or amended certificate of occupancy path. This is never a minor-work filing.", source_url: "https://www.nyc.gov/site/buildings/industry/project-requirements-registrant-deck-allowable-without-rdp.page" },
  }},
  austin: { source_url: "https://www.austintexas.gov/development-services/fencing-regulations", projects: {
    deck: { summary: "In Austin, a small detached deck can be exempt from a building permit when it is no more than 200 square feet, no more than 30 inches above grade, not attached to the house and not in a flood hazard area. Attached, larger, taller or floodplain decks go through residential review as a small project.", source_url: "https://www.austintexas.gov/development-services/fencing-regulations" },
    fence: { summary: "An Austin fence needs a permit if it is in a floodplain, more than 7 feet high at any point, or more than 6 feet high on residential property along a public right of way other than an alley. A solid fence along a property line may be up to 6 feet, and up to 8 feet in defined cases with written consent of adjoining owners. All fences must meet city height and safe fencing rules with or without a permit.", source_url: "https://www.austintexas.gov/development-services/fencing-regulations" },
    water_heater: { summary: "Water heater replacement in Austin is trade permit work, typically a plumbing permit pulled through Austin Build and Connect, with inspection of the installed unit. Confirm fuel type, location and venting requirements with Development Services before the swap.", source_url: "https://www.austintexas.gov/development-services/fencing-regulations" },
    roof: { summary: "Austin reroofing generally needs a permit when roof decking or structural elements are replaced or the work exceeds exempt repair limits for one and two family homes. Exempt work must still meet the building code and other ordinances, and floodplain status can change the answer.", source_url: "https://www.austintexas.gov/development-services/fencing-regulations" },
    adu: { summary: "An Austin accessory dwelling unit goes through residential plan review with site plan, floor plans and utility checks. Lot size, impervious cover, floodplain and tree protection rules decide feasibility before design money is spent, so run permit_history on the address and confirm zoning with Development Services first.", source_url: "https://www.austintexas.gov/development-services/fencing-regulations" },
  }},
};
function cityArg(args) { return normCity(args && args.city); }
const CITY_SCHEMA = { type: "string", description: "City: chicago, nyc or austin." };

async function fetchPermits(env, city, where, order, limit) {
  const cfg = CITY_CONFIG[city];
  return socrata(env, cfg.domain, cfg.permits_id, { $where: where || undefined, $order: order, $limit: limit || 25 });
}
function normPermit(city, r) {
  if (city === "chicago") return { permit_number: r.permit_ || null, type: r.permit_type || null, work_type: r.work_type || null, status: r.permit_status || null, milestone: r.permit_milestone || null, issue_date: (r.issue_date || "").slice(0, 10) || null, address: [r.street_number, r.street_direction, r.street_name].filter(Boolean).join(" "), reported_cost: r.reported_cost ? Number(r.reported_cost) : null, total_fee: r.total_fee ? Number(r.total_fee) : null, contractor: contractorChicago(r), description: (r.work_description || "").slice(0, 300) || null };
  if (city === "nyc") return { permit_number: r.permit_si_no || null, job_number: r.job__ || null, type: r.permit_type || null, work_type: r.work_type || null, status: r.permit_status || null, filing_status: r.filing_status || null, issue_date: r.issuance_date || null, expiration_date: r.expiration_date || null, address: [r.house__, r.street_name].filter(Boolean).join(" ").replace(/\s+/g, " "), borough: r.borough || null, contractor: [r.permittee_s_first_name, r.permittee_s_last_name].filter(Boolean).join(" ") || r.permittee_s_business_name || null, description: null };
  return { permit_number: r.permit_number || null, type: r.permit_type_desc || r.permittype || null, work_type: r.work_class || null, status: r.status_current || null, issue_date: (r.issue_date || "").slice(0, 10) || null, address: r.original_address1 || r.permit_location || null, contractor: r.contractor_company_name || r.contractor_full_name || null, valuation: r.total_job_valuation ? Number(r.total_job_valuation) : null, description: (r.description || "").slice(0, 300) || null };
}
function addressWhere(city, address) {
  const p = parseAddress(address);
  if (!p.streetKey) return null;
  if (city === "chicago") { const parts = []; if (p.house) parts.push(`street_number='${esc(p.house)}'`); parts.push(`upper(street_name) like '%${esc(p.streetKey)}%'`); return parts.join(" AND "); }
  if (city === "nyc") { const parts = []; if (p.house) parts.push(`house__='${esc(p.house)}'`); parts.push(`upper(street_name) like '%${esc(p.streetKey)}%'`); return parts.join(" AND "); }
  return `upper(original_address1) like '%${esc(p.raw)}%'`;
}
function orderFor(city) { return city === "nyc" ? "dobrundate DESC" : "issue_date DESC"; }

const TOOLS = {
  permit_history: {
    title: "Permit History by Address",
    example: "permit_history with city chicago and address 1350 N Wells St",
    description: "What work has been done on this property — is it a go or a no-go? Returns a verdict line (permit count and most recent activity) first, then the normalized recent permits with type, status, issue date, cost, and contractor where the city publishes it. Covers Chicago, New York City, and Austin, read live from the cities' Socrata permit datasets at call time. Use permit_search instead when you do not have one exact address — it filters across addresses by type, status, and date; permit_history is the single-address view.",
    inputSchema: { type: "object", properties: { city: CITY_SCHEMA, address: { type: "string", description: "Street address or street fragment, house number plus street name works best." }, limit: { type: "integer", description: "Max permits to return, default 15, max 50." } }, required: ["city", "address"] },
    outputSchema: envelopeSchema({ verdict: { type: "string" }, city: { type: "string" }, address: { type: "string" }, count_returned: { type: "integer" }, permits: { type: "array" } }, ["verdict"]),
    annotations: READ_ONLY,
    // Paid gate (chassis v1.2.7, wave 1): the full report runs only
    // for a paid-tier fleet key, $9 per address report (approved
    // Dec 28, 2026). Everyone else gets the paid_required envelope
    // with this bounded taste: the permit count and the most recent
    // permit line for the address, never the records themselves.
    paidRequired: true,
    paidPrice: { amount_usd: 9, unit: "per address report", label: "$9 per address report" },
    paidRequiredNote: "the full permit history report for one address: the verdict line plus the returned permit records with type, status, issue date, reported cost and contractor where the city publishes it",
    paidTaste: async (args, data, ctx) => {
      const city = cityArg(args); if (!city) return null;
      if (!args.address) return null;
      const where = addressWhere(city, args.address); if (!where) return null;
      const env = ctxEnv(ctx); const cfg = CITY_CONFIG[city];
      const counts = await socrata(env, cfg.domain, cfg.permits_id, { $where: where, $select: "count(*) as n" });
      const total = counts && counts[0] ? Number(counts[0].n ?? counts[0].count) : 0;
      let recent = null;
      if (total > 0) {
        const rows = await fetchPermits(env, city, where, orderFor(city), 1);
        if (rows.length) { const p = normPermit(city, rows[0]); recent = { type: p.type, status: p.status, issue_date: p.issue_date }; }
      }
      return { city, address: args.address, permit_count: total, most_recent_permit: recent,
        note: "Free taste: the permit count and the most recent permit line only. The paid report adds the verdict line and every returned record with status, cost and contractor where the city publishes it." };
    },
    async run(args, data, ctx) {
      const city = cityArg(args); if (!city) return toolError("city must be one of: chicago, nyc, austin.");
      if (!args.address) return toolError("address is required, for example 1350 N Wells St.");
      const where = addressWhere(city, args.address); if (!where) return toolError("address needs at least a street name.");
      const limit = Math.min(Math.max(parseInt(args.limit) || 15, 1), 50);
      let rows; try { rows = await fetchPermits(ctxEnv(ctx), city, where, orderFor(city), limit); } catch (e) { return toolError(`Live permit query failed: ${e.message}`); }
      const permits = rows.map((r) => normPermit(city, r));
      const verdict = permits.length ? `${permits.length} permit record(s) found for ${args.address} in ${CITY_CONFIG[city].label}. Most recent: ${permits[0].type || "permit"} on ${permits[0].issue_date || "unknown date"}, status ${permits[0].status || "unknown"}.` : `No permit records found for ${args.address} in ${CITY_CONFIG[city].label}. Clean empty result: no permits matched this address in the live dataset.`;
      return dataResult({ verdict, city, address: args.address, count_returned: permits.length, permits }, data);
    },
  },
  permit_search: {
    title: "Search Permits by City, Type, Status and Date",
    example: "permit_search with city austin and status Active",
    description: "What permits match this contractor, work type, or status in one city? Scans recent permits with optional filters for permit/work type text, status, an issued-since date, and a business or applicant name fragment, and returns a verdict line plus normalized permit rows, read live from city data. Use it to comp recent contractor activity, check a business by name, spot expired or active work, or size a neighborhood pipeline. Name matching differs by city: Chicago matches any permit contact name field including applicant and contractor contacts; Austin matches contractor company, contractor full name, applicant name and applicant organization; New York City matches permittee business and permittee name on the permit issuance record (NYC applicant names live in the DOB job filings used by inspection_status).",
    inputSchema: { type: "object", properties: { city: CITY_SCHEMA, permit_type: { type: "string", description: "Free text matched against permit and work type fields." }, status: { type: "string", description: "Status text matched against the city status field, for example ACTIVE, ISSUED or Active." }, name: { type: "string", description: "Business, contractor or applicant name fragment. Chicago: any contact name field. Austin: contractor company, contractor name, applicant name or organization. NYC: permittee business or name on the permit record." }, since: { type: "string", description: "Only permits issued on or after this date, YYYY-MM-DD. Not supported for NYC issuance dates, which are text in the source." }, limit: { type: "integer", description: "Max rows, default 20, max 50." } }, required: ["city"] },
    outputSchema: envelopeSchema({ verdict: { type: "string" }, city: { type: "string" }, count_returned: { type: "integer" }, permits: { type: "array" } }, ["verdict"]),
    annotations: READ_ONLY,
    async run(args, data, ctx) {
      const city = cityArg(args); if (!city) return toolError("city must be one of: chicago, nyc, austin.");
      const parts = [];
      if (args.status) { const f = city === "austin" ? "status_current" : "permit_status"; parts.push(`upper(${f}) like '%${esc(String(args.status).toUpperCase())}%'`); }
      if (args.permit_type) { const t = esc(String(args.permit_type).toUpperCase()); if (city === "chicago") parts.push(`(upper(permit_type) like '%${t}%' OR upper(work_type) like '%${t}%')`); else if (city === "nyc") parts.push(`(upper(permit_type) like '%${t}%' OR upper(work_type) like '%${t}%')`); else parts.push(`(upper(permit_type_desc) like '%${t}%' OR upper(work_class) like '%${t}%')`); }
      if (args.name) { const n = esc(String(args.name).toUpperCase()); if (city === "chicago") { const ors = []; for (let i = 1; i <= 15; i++) ors.push(`upper(contact_${i}_name) like '%${n}%'`); parts.push("(" + ors.join(" OR ") + ")"); } else if (city === "nyc") parts.push(`(upper(permittee_s_business_name) like '%${n}%' OR upper(permittee_s_first_name) like '%${n}%' OR upper(permittee_s_last_name) like '%${n}%')`); else parts.push(`(upper(contractor_company_name) like '%${n}%' OR upper(contractor_full_name) like '%${n}%' OR upper(applicant_full_name) like '%${n}%' OR upper(applicant_org) like '%${n}%')`); }
      if (args.since && city !== "nyc") parts.push(`issue_date >= '${esc(args.since)}T00:00:00'`);
      const limit = Math.min(Math.max(parseInt(args.limit) || 20, 1), 50);
      let rows; try { rows = await fetchPermits(ctxEnv(ctx), city, parts.join(" AND "), orderFor(city), limit); } catch (e) { return toolError(`Live permit search failed: ${e.message}`); }
      const permits = rows.map((r) => normPermit(city, r));
      const verdict = permits.length ? `${permits.length} permit(s) matched in ${CITY_CONFIG[city].label}. Newest: ${permits[0].issue_date || "unknown date"}, ${permits[0].type || "permit"}, status ${permits[0].status || "unknown"}.` : `No permits matched those filters in ${CITY_CONFIG[city].label}.`;
      return dataResult({ verdict, city, filters: { permit_type: args.permit_type || null, status: args.status || null, since: args.since || null, name: args.name || null }, count_returned: permits.length, permits }, data);
    },
  },
  inspection_status: {
    title: "Inspection and Violation Status",
    example: "inspection_status with city chicago and address 1445 W Taylor St",
    description: "What is the latest inspection or violation status at this address? Returns the newest inspection-side record for an address or permit number, from the live city source: Chicago reads the Building Violations dataset (inspection status, category, violation outcomes); NYC reads DOB job filings (job status and sign-off); Austin reads current permit status, since Austin publishes status on the permit record itself.",
    inputSchema: { type: "object", properties: { city: CITY_SCHEMA, address: { type: "string", description: "Street address, house number plus street name." }, permit_number: { type: "string", description: "Optional permit or job number to look up instead of an address." }, limit: { type: "integer", description: "Max rows, default 15, max 50." } }, required: ["city"] },
    outputSchema: envelopeSchema({ verdict: { type: "string" }, city: { type: "string" }, records: { type: "array" } }, ["verdict"]),
    annotations: READ_ONLY,
    async run(args, data, ctx) {
      const city = cityArg(args); if (!city) return toolError("city must be one of: chicago, nyc, austin.");
      if (!args.address && !args.permit_number) return toolError("Provide address or permit_number.");
      const env = ctxEnv(ctx); const cfg = CITY_CONFIG[city]; const limit = Math.min(Math.max(parseInt(args.limit) || 15, 1), 50);
      try {
        if (city === "chicago") {
          let where;
          if (args.permit_number) { const rows = await fetchPermits(env, city, `permit_='${esc(args.permit_number)}'`, "issue_date DESC", 5); const recs = rows.map((r) => normPermit(city, r)); return dataResult({ verdict: recs.length ? `Permit ${args.permit_number} in Chicago: status ${recs[0].status || "unknown"}, milestone ${recs[0].milestone || "unknown"}.` : `Permit ${args.permit_number} not found in Chicago permits.`, city, records: recs }, data); }
          where = addressWhere(city, args.address).replace("street_name", "street_name");
          // violations street_name has no suffix, same streetKey logic applies
          const rows = await socrata(env, cfg.domain, cfg.violations_id, { $where: where, $order: "violation_date DESC", $limit: limit });
          const records = rows.map((r) => ({ address: r.address || null, violation_date: (r.violation_date || "").slice(0, 10) || null, inspection_status: r.inspection_status || null, inspection_category: r.inspection_category || null, violation_status: r.violation_status || null, violation_code: r.violation_code || null, description: r.violation_description || null, ordinance: r.violation_ordinance || null }));
          const verdict = records.length ? `${records.length} building violation and inspection record(s) for ${args.address} in Chicago. Latest: ${records[0].violation_date || "unknown date"}, inspection ${records[0].inspection_status || "unknown"}, violation ${records[0].violation_status || "unknown"}.` : `No building violation or inspection records found for ${args.address} in Chicago. Clean empty result.`;
          return dataResult({ verdict, city, dataset: cfg.violations_name, records }, data);
        }
        if (city === "nyc") {
          let where;
          if (args.permit_number) where = `job__='${esc(args.permit_number)}'`;
          else { const p = parseAddress(args.address); const parts = []; if (p.house) parts.push(`house__='${esc(p.house)}'`); parts.push(`upper(street_name) like '%${esc(p.streetKey)}%'`); where = parts.join(" AND "); }
          const rows = await socrata(env, cfg.domain, cfg.jobs_id, { $where: where, $order: "dobrundate DESC", $limit: limit });
          const records = rows.map((r) => ({ job_number: r.job__ || null, address: [r.house__, r.street_name].filter(Boolean).join(" ").replace(/\s+/g, " "), borough: r.borough || null, job_type: r.job_type || null, job_status: r.job_status || null, job_status_description: r.job_status_descrp || null, latest_action_date: r.latest_action_date || null, signoff_date: r.signoff_date || null, description: (r.job_description || "").slice(0, 300) || null }));
          const verdict = records.length ? `${records.length} DOB job filing(s) for ${args.address || args.permit_number} in New York City. Latest status: ${records[0].job_status_description || records[0].job_status || "unknown"}${records[0].signoff_date ? ", signed off " + records[0].signoff_date : ", not signed off in this record"}.` : `No DOB job filings found for ${args.address || args.permit_number} in New York City. Clean empty result.`;
          return dataResult({ verdict, city, dataset: cfg.jobs_name, records }, data);
        }
        const where = args.permit_number ? `permit_number like '%${esc(args.permit_number)}%'` : addressWhere(city, args.address);
        const rows = await fetchPermits(env, city, where, "issue_date DESC", limit);
        const records = rows.map((r) => normPermit(city, r));
        const verdict = records.length ? `${records.length} Austin permit(s) with current status for ${args.address || args.permit_number}. Latest: ${records[0].permit_number || "permit"}, status ${records[0].status || "unknown"}, issued ${records[0].issue_date || "unknown"}. Austin publishes inspection progress as permit status on the permit record.` : `No Austin permits found for ${args.address || args.permit_number}. Clean empty result.`;
        return dataResult({ verdict, city, dataset: cfg.permits_name, records }, data);
      } catch (e) { return toolError(`Live inspection query failed: ${e.message}`); }
    },
  },
  code_requirements: {
    title: "Building Code Requirements by City and Project",
    example: "code_requirements with city chicago and project_type deck",
    description: "What does this city require for this kind of project? Returns the curated permit and code requirements for a project type in one city (deck, fence, water_heater, roof, adu), compiled from official city building pages; every result carries its official source URL and a verify-with-the-city framing. Use before quoting a permit path to a client or underwriting a project.",
    inputSchema: { type: "object", properties: { city: CITY_SCHEMA, project_type: { type: "string", description: "Project type: deck, fence, water_heater, roof or adu. Aliases like water heater and accessory dwelling unit are accepted." } }, required: ["city", "project_type"] },
    outputSchema: envelopeSchema({ verdict: { type: "string" }, city: { type: "string" }, project_type: { type: "string" }, summary: { type: "string" }, source_url: { type: "string" }, legal: { type: "string" } }, ["verdict", "legal"]),
    annotations: READ_ONLY,
    async run(args, data, ctx) {
      const city = cityArg(args); if (!city) return toolError("city must be one of: chicago, nyc, austin.");
      let pt = String(args.project_type || "").toLowerCase().replace(/[\s-]+/g, "_");
      if (pt === "waterheater" || pt === "hot_water_heater") pt = "water_heater";
      if (pt === "accessory_dwelling_unit" || pt === "granny_flat" || pt === "coach_house") pt = "adu";
      if (pt === "roofing" || pt === "reroof") pt = "roof";
      const entry = CODE_REQ[city].projects[pt];
      if (!entry) return toolError(`No curated requirements for project_type ${args.project_type}. Try deck, fence, water_heater, roof or adu. ${LEGAL}`);
      return dataResult({ verdict: `${CITY_CONFIG[city].label} ${pt}: ${entry.summary.split(".")[0]}. Full summary and official source in this result. ${LEGAL}`, city, project_type: pt, summary: entry.summary, source_url: entry.source_url, legal: LEGAL }, data);
    },
  },
  city_coverage: {
    title: "City Coverage, Dataset Counts and Freshness",
    example: "city_coverage with no arguments",
    description: "Which cities does this cover, and how fresh is the data right now? Returns every covered city with its Socrata datasets and live row counts fetched at call time. Call this to confirm coverage and freshness before relying on a permit_history or inspection_status answer for a money decision.",
    inputSchema: { type: "object", properties: { city: { type: "string", description: "Optional: limit to chicago, nyc or austin." } } },
    outputSchema: envelopeSchema({ verdict: { type: "string" }, cities: { type: "array" } }, ["verdict"]),
    annotations: READ_ONLY,
    async run(args, data, ctx) {
      const env = ctxEnv(ctx);
      const wanted = args.city ? [cityArg(args)].filter(Boolean) : Object.keys(CITY_CONFIG);
      if (args.city && !wanted.length) return toolError("city must be one of: chicago, nyc, austin.");
      const out = [];
      for (const city of wanted) {
        const cfg = CITY_CONFIG[city];
        const entry = { city, label: cfg.label, domain: cfg.domain, datasets: [], name_search: city === "chicago" ? { supported: true, via: "permit_search name argument", fields: "contact_1_name through contact_15_name (applicant, owner and contractor contacts)" } : city === "austin" ? { supported: true, via: "permit_search name argument", fields: "contractor_company_name, contractor_full_name, applicant_full_name, applicant_org" } : { supported: true, via: "permit_search name argument", fields: "permittee_s_business_name, permittee_s_first_name, permittee_s_last_name on DOB Permit Issuance; applicant names are on DOB Job Application Filings and surface through inspection_status" } };
        const ids = [[cfg.permits_id, cfg.permits_name]]; if (cfg.violations_id) ids.push([cfg.violations_id, cfg.violations_name]); if (cfg.jobs_id) ids.push([cfg.jobs_id, cfg.jobs_name]);
        for (const [id, name] of ids) {
          let count = null, live = false;
          try { const r = await socrata(env, cfg.domain, id, { $select: "count(*)" }); count = r[0] ? Number(r[0].count) : null; live = true; } catch {}
          entry.datasets.push({ id, name, live_count: count, live_count_fetched: live });
        }
        out.push(entry);
      }
      const total = out.reduce((a, c) => a + c.datasets.reduce((x, d) => x + (d.live_count || 0), 0), 0);
      return dataResult({ verdict: `Coverage: ${out.map((c) => c.label).join(", ")}. Live rows counted this call: ${total.toLocaleString("en-US")} across ${out.reduce((a, c) => a + c.datasets.length, 0)} datasets. Data is queried live, so freshness is the city Socrata feed itself.`, cities: out }, data);
    },
  },
};
// The chassis passes call context, not env, into tool.run; env is stashed
// on the context by handleRpc via globalThis for these live queries.
function ctxEnv(ctx) { return (ctx && ctx.env) || globalThis.__permitsEnv || {}; }
