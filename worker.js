// permits — Permits and Building Code Intelligence MCP server (fleet chassis v1.1.1).
//
// Model Context Protocol server over Streamable HTTP (JSON-RPC 2.0),
// implemented with no dependencies so it runs as a plain Cloudflare
// Worker module. Chassis forked from granary-mcp / cah-mcp (the proven
// fleet pattern), with the milk-program Lane 2 key funnel built in.
//
// Routes:
//   POST / or /mcp                  MCP JSON-RPC endpoint
//   GET  / or /mcp                  JSON index (with live data block)
//   GET  /health                    liveness
//   GET  /llms.txt                  plain-text server summary for agents
//   GET  /server-card, /mcp/server-card
//                                   SEP-2127 MCP Server Card
//   GET  /.well-known/ai-catalog.json
//                                   AI Catalog entry pointing at the card
//   GET  /.well-known/glama.json   Glama ownership file
//   GET  /.well-known/skills/index.json,
//        /.well-known/agent-skills/index.json
//                                   Agent Skills discovery index (v0.2.0)
//   GET  /.well-known/skills/<name>/SKILL.md (and agent-skills twin)
//                                   skill payload the index points at
//   GET  /admin/tool-stats         ToolStats DO read (X-Admin-Secret)
//   GET  /trust                     trust page (live data + golden sample)
//   GET  /robots.txt, /sitemap.xml  crawler directives + public-page map
//   GET  /.well-known/mcp/server-card.json
//                                   well-known server card (static
//                                   Smithery-format card when the
//                                   server's config stamps one, else
//                                   the live SEP-2127 card)
//   GET  /receipts/{id}             receipt lookup (requester key or admin)
//   POST /receipts/verify           verify a held receipt (unauthenticated)
//   GET  /.well-known/receipt-keys.json
//                                   receipt signing keys (receipts servers)
//
// KEY FUNNEL (fleet-shared): every tools/call resolves an optional
// Bearer key against the shared fleet key store (the cah-api-tiers
// worker's GET /v1/usage on its workers.dev host; a Worker fetching
// another Worker's custom domain on the same zone does not reliably
// reach it, verified 2026-12-12). Any verified tier, free included,
// makes the caller keyed. Invalid or unreachable store = anonymous,
// fail soft, never an outage. Daily caps on tools/call ONLY:
// anonymous 25 per IP per PT day, keyed 1,000 per key-hash per PT day
// (SHA-256 prefix; the raw key is never stored or logged). Buckets are
// per-isolate in-memory: a funnel nudge, not a hard billing gate.
// initialize / tools/list / ping are never capped.
//
// Every data result carries the source line as a second text block.
// Error results carry NO structuredContent (an error payload cannot
// satisfy a tool's outputSchema; strict validators would reject the
// error itself). No em dashes in any user-facing string.

// Fleet chassis version. Reported on /health, the GET index,
// /admin/tool-stats and llms.txt, so "which chassis is live where" is
// a fact read from the server, never a guess from a ledger.
// v1.1.0 (2026-12-28, synergy audit BUILD-NOW #1): cross-server
// pointer engine (one pointer max, adjacency or cap-hit only, never
// on paid-tier results, no extra upstream call to decide it) +
// pointer_fired counters + per-key-hash usage counting in ToolStats
// for the cross-server key rollup. See
// mcp-fleet/synergies-2026-12-28/specs/cross-pointer-and-fleet-key.md
// v1.2.2 (2026-12-29): MCP-advertised surface reduced to tools only.
// initialize no longer advertises the resources capability or the
// SEP-2640 skills extension, and resources/*, prompts/* and skills/*
// over MCP return method-not-found, matching the shape Anthropic's
// Connectors Directory reader approved on the non-chassis servers
// (CAH, UK Companies). The directory reader failed all 10 chassis
// servers with "couldn't read everything that your server lists"
// while the tools themselves measured clean; see
// mcp-fleet/claude-submissions-2026-12-29/NEEDS-CHANGES-DIAGNOSIS.md.
// Skills are still published over HTTP at /.well-known/skills/
// (the skills.sh surface, unchanged). If the skills extension is
// ever re-advertised over MCP, first make skills/list return the
// sha256:-prefixed digest format the well-known index uses and
// implement resources/templates/list (empty list) under any
// declared resources capability.
// v1.2.3 (2026-12-30, CTR program W1): agent measurement in the
// ToolStats DO. initialize events carry a privacy-preserving agent
// fingerprint (SHA-256 over clientInfo name+version +
// protocolVersion + key-id-or-IP-/24; no raw IPs stored, ever),
// tools/list and tools/call events join to sessions (Mcp-Session-Id
// when the client sends one, else a hash of IP /24 + presented-key
// hash + user-agent), and GET /admin/tool-stats gains an `agents`
// block: initialize events, unique fingerprints, tools/list events,
// first-call and repeat-call sessions, payoff sessions, keyed
// sessions, per-client-family counts. Known crawler/inspector
// clients (fleet-health, ctr-program-probe, glama, registry,
// validator patterns) are bucketed `crawler` and excluded from the
// agent metrics. Spec: mcp-fleet/agent-ctr-2026-12-30/MEASUREMENT.md.
// Tool behavior is unchanged: measurement is awaited but
// fail-silent, and no response byte depends on it.
// v1.2.4 (2026-12-30, SEO pass): head layer only. /trust gains a
// task-language title + meta description + canonical + JSON-LD from
// config seo_title/seo_description; new GET routes /robots.txt
// (content-signals preamble preserved + allow-all + sitemap),
// /sitemap.xml, and /.well-known/mcp/server-card.json (static
// Smithery-format card when config stamps one, else the live
// SEP-2127 card). No tool, price, cap or data behavior changed.
// v1.2.5 (2026-12-30, CTR program W4 funnel pilot, config-gated):
// funnel responses per mcp-fleet/agent-ctr-2026-12-30/FUNNEL.md,
// live first on Commerce Verify. When a server's config carries a
// "funnel" block: (1) an anonymous cap hit returns a normal
// (isError: false) structured envelope — status cap_reached, the
// limit, a bounded honest taste from the tools module's optional
// funnelTaste(data, tool) hook (counts / verdict class / standing
// summary only, never records, never fabricated; once per caller
// per day, later hits get the short form), a machine-readable
// next_step an agent can execute, and the paid_path from config —
// instead of the plain error text; the receipt still writes for
// the denied call and rides in _meta as usual. (2) A tool declaring
// keyRequired answers keyless callers with the same envelope
// family at status key_required (no Commerce Verify tool is keyed
// today; the branch is harness-verified). (3) A tool may declare
// routeError(args, message) returning {tool, why, with}; when it
// returns one, the error result gains that object as a second text
// block (the {error, try_instead} shape) and in _meta.try_instead
// (error results still carry NO structuredContent, per the header
// rule). (4) Successful results from config "hero_tools" gain the
// _meta.fleet state footer {keyed, calls_today_scope,
// sibling_hint?}. Servers without a funnel block keep the exact
// pre-v1.2.5 behavior in every path. No tier, cap, or price change.
// v1.2.6 (2026-12-30, surface-pruning pass, craft study L8): a
// client may connect with ?profile=lite (or the header
// X-MCP-Profile: lite) to receive only the server's lite tool set
// (config.json "lite_tools": hero/verdict tools plus discovery).
// No profile requested, or no lite set stamped, = the full surface,
// byte-identical to pre-v1.2.6 behavior in every path. tools/call
// for a tool outside the lite set answers -32602, the same shape
// as an unknown tool. No tier, cap, or price change.
// v1.2.7 (2026-12-30, paid-gate wave 1): tool-level paidRequired
// flag in dispatch. A tool declaring paidRequired runs only for a
// verified paid-tier key (tier rank >= paid in the fleet key
// store's table, the same ranks the CAH worker uses: free 0,
// paid 1, growth 2, data 3, license 4, elevated 5; unknown tiers
// rank 0). Everyone else (anonymous, free key, invalid or
// unreachable key) gets the paid_required envelope in the v1.2.5
// funnel family: status paid_required, the tool's declared price,
// an executable next_step for getting a paid key, would_return
// from the tool's paidRequiredNote, an optional try_instead free
// sibling, and an optional bounded taste from the tool's
// paidTaste(args, data, callCtx) hook (counts and a standing line
// only, never the paid payload). The tool does not run for unpaid
// callers, so nothing it would have charged for is computed or
// leaked. NOT gated on a config funnel block: enforcement must
// not depend on funnel opt-in. Servers whose tools declare no
// paidRequired behave exactly as before. Wave 1: license-roster
// roster_check ($1 per member checked, hard gate; check_license
// stays the free taste) and permits permit_history ($9 per
// address report, with the count + most-recent-permit taste).
// Prices approved by Jordan 2026-12-28, gate approved 2026-12-30.
// Audit: mcp-fleet/paid-tools-2026-12-30/PAID-TOOLS.md; build
// receipt: mcp-fleet/paid-gate-wave1-2026-12-30/RECEIPT.md.
// v1.2.8 (2026-12-30, paid-gate wave 1B): close the trust-page
// bypass and correct the access copy on servers with paid-tier
// tools. The trust page's golden sample ran the configured tool
// inside the worker, bypassing dispatch, so a server whose golden
// tool is paidRequired published the full paid output on a public
// page (permits: the $9 permit_history report for the golden
// address). The sample now renders the tool's free layer instead:
// the paidTaste hook's taste when the tool declares one, labeled
// as the free taste with the tool's paid price named; a paid-tier
// golden tool with no taste hook renders the label only, never
// the tool. The llms.txt Access section, the trust page Access
// paragraph, and the index tier line gain a paid-tier sentence
// (the paid-tier tools and their declared prices, and that a free
// key does not unlock them) on servers that declare paidRequired
// tools. Servers with no paidRequired tools are byte-unaffected
// in every path. No price, tier, cap, or gate change.
// Receipt: mcp-fleet/paid-gate-wave1-2026-12-30/RECEIPT-WAVE1B.md.
const CHASSIS_VERSION = "1.2.8";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0]; // latest supported

// === FLEET CHASSIS CONFIG (per-server, stamped by build.py) =========
// CONFIG-BEGIN
// slug, name, hostname, tools module placeholder, data config live in config.json
// CONFIG-END
const SERVER_INFO = {
  name: "permits-mcp",
  version: "1.0.0",
  title: "Permits and Building Code Intelligence",
  websiteUrl: "https://permits-mcp.jzeichner.workers.dev/",
};
const REGISTRY_NAME = "app.classactionhero/permits";
const SOURCE = "Live Socrata open data: Chicago Building Permits and Building Violations, NYC DOB Permit Issuance and Job Application Filings, Austin Issued Construction Permits, plus official city building guidance pages";
const HUMAN_URL = "https://permits-mcp.jzeichner.workers.dev/";
const MCP_ENDPOINT = "https://permits-mcp.jzeichner.workers.dev/mcp";
const SOURCE_LINE = "Source: Live Socrata open data from data.cityofchicago.org, data.cityofnewyork.us and data.austintexas.gov, queried at call time. Verify with the city before filing. This is general information, not legal advice.";
const INSTRUCTIONS = "Use permit_history for a go or no-go read on a specific address in Chicago, New York City or Austin. Use permit_search to scan recent permits by city, type, status or date. Use inspection_status for inspection and violation outcomes and job sign-off status. Use code_requirements for curated per-city project requirements with official sources. Use city_coverage for dataset counts and freshness. Addresses work best as house number plus street name, for example 1350 N Wells St.";
const CARD_DESCRIPTION = "This is the fleet canonical permit-history and inspection-status server. Permits-deep intelligence for Chicago, NYC and Austin: live permit history by address, permit search, inspection and violation status, and curated building code requirements with official city sources. Built for contractors, general contractors and real estate investors making go or no-go decisions.";
// SEP-2127 conformance (2026-12-30): the server card's description
// is capped at 100 chars by the normative schema, so the card uses
// this short description (config.json "card_description" — the
// server's Official Registry description, verbatim) and falls back
// to CARD_DESCRIPTION when a server has not stamped one.
const CARD_SHORT_DESCRIPTION = "Permit history, inspection status and code requirements for Chicago, NYC and Austin.";
// Search/answer-engine head layer (SEO pass 2026-12-30, chassis
// v1.2.4): per-server task-language title + meta description for the
// one HTML page this server serves (/trust), stamped by build.py
// from config.json "seo_title" / "seo_description" (empty = fall
// back to the server title / card description). WELLKNOWN_CARD is
// the static Smithery-format server card stamped from config
// "wellknown_card_file" (null = serve the live SEP-2127 card at the
// well-known path instead).
const SEO_TITLE = "Building permit history by address for Chicago, NYC and Austin — Permits and Building Code Intelligence";
const SEO_DESCRIPTION = "What work has been done on this property, and is it a go or a no-go? Live building permit history, inspection and violation status, and code requirements for Chicago, New York City and Austin, read from city open data at call time.";
const WELLKNOWN_CARD = null;
// robots.txt: Cloudflare's content-signals reservation preamble
// (the text the platform served for /robots.txt before the worker
// owned the route; preserved verbatim) plus an explicit allow-all
// group and the sitemap pointer, appended in robotsTxt().
const ROBOTS_PREAMBLE = `# As a condition of accessing this website, you agree to abide by the following
# content signals:

# (a)  If a content-signal = yes, you may collect content for the corresponding
#      use.
# (b)  If a content-signal = no, you may not collect content for the
#      corresponding use.
# (c)  If the website operator does not include a content signal for a
#      corresponding use, the website operator neither grants nor restricts
#      permission via content signal with respect to the corresponding use.

# The content signals and their meanings are:

# search:   building a search index and providing search results (e.g., returning
#           hyperlinks and short excerpts from your website's contents). Search does not
#           include providing AI-generated search summaries.
# ai-input: inputting content into one or more AI models (e.g., retrieval
#           augmented generation, grounding, or other real-time taking of content for
#           generative AI search answers).
# ai-train: training or fine-tuning AI models.

# ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS RESERVATIONS OF
# RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN UNION DIRECTIVE 2019/790 ON COPYRIGHT
# AND RELATED RIGHTS IN THE DIGITAL SINGLE MARKET.`;
function robotsTxt() {
  return ROBOTS_PREAMBLE +
    "\n\nUser-agent: *\nAllow: /\n\nSitemap: https://permits-mcp.jzeichner.workers.dev/sitemap.xml\n";
}
function sitemapXml() {
  const paths = ["/", "/trust", "/llms.txt", "/server-card"];
  if (PRIVACY) paths.push("/privacy");
  const rows = paths.map((p) =>
    `  <url><loc>https://permits-mcp.jzeichner.workers.dev${p}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}
function trustJsonLd() {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SERVER_INFO.title,
    description: SEO_DESCRIPTION || CARD_DESCRIPTION,
    url: "https://permits-mcp.jzeichner.workers.dev/",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any (MCP client)",
    publisher: {
      "@type": "Organization",
      name: "Class Action Hero",
      url: "https://classactionhero.app",
    },
  });
}
// Cross-server pointers for THIS server (stamped from config.json
// "pointers" by build.py; empty array = no pointers, the default).
// Entry: {sibling_slug, sibling_name, sibling_host, trigger_tools[],
// triggers: ["adjacency"|"cap"], condition: {field, op, value},
// line_template}. line_template may use {field} placeholders read
// from the result payload and {sibling} for the sibling slug.
const POINTERS = [{"sibling_slug": "local-services", "trigger_tools": ["get_permit", "search_permits"], "triggers": ["adjacency", "cap"], "condition": {"field": "applicant_business_match", "op": "eq", "value": "listed"}, "line_template": "local-services lists this applicant as a bookable business. Source: Fleet directory https://classactionhero.app/api/", "cap_line": "local-services lists bookable local businesses in covered metros. Source: Fleet directory https://classactionhero.app/api/"}];
// Funnel responses (chassis v1.2.5, CTR program W4; stamped by
// build.py from config.json "funnel": {taste_mode, hero_tools: [],
// paid_path: {summary, url} | null}; null = funnel off, the
// default for every server that does not opt in).
const FUNNEL = null;
// Lite tool set for the ?profile=lite surface (chassis v1.2.6;
// stamped by build.py from config.json "lite_tools": an array of
// tool names, or null = no lite profile on this server).
const LITE_TOOLS = ["permit_history", "permit_search", "inspection_status", "code_requirements"];
// Agent Skills served by this server (SEP-2640, stamped by build.py
// from config.json "skills": [{name, description, content}]).
const SKILLS = [{"name": "permit-verdict-report", "description": "Use when a user asks what was permitted at an address, whether work was legal, or what a property's permit history says before buying, hiring, or building. Teaches the canonical flow: free taste on one address, the $9 permit verdict report per address, and presenting the verdict with jurisdiction, dataset, and as-of stamps. This server is the fleet's canonical permit source; other servers consume it.", "content": "---\nname: permit-verdict-report\ndescription: Use when a user asks what was permitted at an address, whether work was legal, or what a property's permit history says before buying, hiring, or building. Teaches the canonical flow: free taste on one address, the $9 permit verdict report per address, and presenting the verdict with jurisdiction, dataset, and as-of stamps. This server is the fleet's canonical permit source; other servers consume it.\n---\n\n## What the skill teaches\n\nWhen the question is address-level permit history in Chicago, NYC, or Austin; what the verdict covers (filed permits and code posture) and what it cannot see (unpermitted work leaves no record, and the answer must say so).\n\n## Canonical call sequence\n\n1) Address + jurisdiction resolution. 2) Free taste (1 address). 3) $9 report for the full verdict. 4) Batch via Pro/Team for portfolio reads.\n\n## Presentation rules (skill body)\n\nVerdict first per address, jurisdiction and dataset named, as-of stamp shown. Absence of a permit record is reported as absence of a record, never as proof no work happened.\n\n## Serving notes (SEP-2640)\n\n- At publish, this spec becomes a single-file `SKILL.md` (frontmatter `name` = `permit-verdict-report`, description above, body = teaches + sequence + presentation) served at `skill://permit-verdict-report/SKILL.md`.\n- Server advertises `io.modelcontextprotocol/skills` under `capabilities.extensions` alongside `resources`; `skills/list` and `skills/get` return the manifest (SHA-256 + size per file); files served via `resources/read`.\n- Keep it compact: one file, no references folder unless a real second file earns its place. Any content edit changes the digest and revokes persisted host approvals, so edits batch into version bumps.\n- Fleet presentation standard inherited by every skill: verdict first, source line verbatim from the server result, freshness stamp shown, paid rungs named only at the point they unlock something.\n"}];
// Per-server privacy page (stamped by build.py from config "privacy").
const PRIVACY = "# Privacy \u2014 Permits and Building Code Intelligence MCP\n\nLast updated December 28, 2026.\n\nOperated by Class Action Hero. Contact: classactionherohq@proton.me\nMCP endpoint: https://permits-mcp.jzeichner.workers.dev/mcp\nRegistry name: app.classactionhero/permits\n\n## Cookies\n\n**This server sets no cookies.** Cloudflare, which hosts the\nserver, may set cookies under its own policy.\n\n## What the server receives when you call it\n\n- **Tool-call arguments**: city, street addresses, permit numbers,\n  permit types and statuses, and business, contractor, or applicant\n  names for name search. Addresses and names you send are forwarded\n  to the city's Socrata open-data endpoint as the query, because\n  this server holds no local copy of the permit data.\n- **Tool-call metadata**: per-tool and per-day call counts in\n  aggregate (fleet ToolStats store, operator-only).\n- **API key identifier, if you use a key.** Anonymous callers are\n  limited to 25 tool calls per day per IP address. A free fleet API\n  key raises the limit to 1,000 per day; send it as an\n  Authorization: Bearer header. Keyed callers are counted by a\n  SHA-256 hash prefix of the key; the raw key is never stored or\n  logged by this server. Keys are issued at\n  https://classactionhero.app/api/ .\n\n## What the server does not do\n\nNo sale of data. No advertising or third-party trackers. Permit\nrecords are public records; this server does not build profiles of\nproperty owners or contractors beyond what the cities publish.\ncode_requirements output is general information, not legal advice.\n\n## Retention\n\nAggregate per-tool, per-day counts, and per-key-hash daily limit\ncounters. Queries are processed at call time against the live city\ndatasets. Deletion or correction requests:\nclassactionherohq@proton.me. Corrections to permit records belong\nto the publishing city.\n\n## What this server's tools access\n\npermit_history, permit_search, inspection_status (live Socrata\nqueries at call time; no local dataset copy, no D1), plus\ncode_requirements (curated requirements baked from official city\npages, each with a source URL) and city_coverage (live dataset\ncounts).\n\n## Data sources\n\nCity open data via Socrata, queried live: Chicago Building Permits\n(ydr8-5enu) and Building Violations (22u3-xenr); New York City DOB\nPermit Issuance (ipu4-2q9a) and DOB Job Application Filings\n(ic3t-wcy2); Austin Issued Construction Permits (3syk-w9eu). About\n12.37 million rows across the five datasets at the 2026-12-28\nprobe; counts change daily and city_coverage returns live counts.\n";
// Golden sample for the trust page (stamped by build.py from config
// "golden": {tool, args}; null = no sample configured).
const GOLDEN = {"tool": "permit_history", "args": {"address": "1350 N Wells St", "city": "chicago"}};
// Audit receipts on/off for this server (config "receipts": true).
// Live only when the server also holds a RECEIPT_SIGNING_KEY secret.
const RECEIPTS_ENABLED = false;
// === END SERVER CONFIG ==============================================

const KEY_VERIFY_URL = "https://cah-api-tiers.jzeichner.workers.dev/v1/usage";
const KEY_PREFIX = "cah_live_";
const KEY_SIGNUP_URL = "https://classactionhero.app/api/";
const DATA_TTL_MS = 15 * 60 * 1000; // in-isolate cache

function todayPT() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

// === DATA LAYER (per-server: loadData + dataBlock) ===================
// loadData(env) returns the server's data handle (cached in-isolate).
// dataBlock(data) returns the runtime freshness block (counts + as-of)
// derived from the loaded data, never from baked constants.
// === END DATA LAYER ==================================================

// ---------------------------------------------------------------------------
// Result envelope: payload as text block + structuredContent, source
// line as a second text block (first block stays plain JSON so
// existing parsers are unaffected).
// ---------------------------------------------------------------------------

function envelope(payload, data) {
  return {
    ...payload,
    source: SOURCE,
    data: dataBlock(data),
    version: todayPT(),
    generated_at: new Date().toISOString(),
  };
}

function dataResult(payload, data) {
  const full = envelope(payload, data);
  return {
    content: [
      { type: "text", text: JSON.stringify(full) },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Error results intentionally have no structuredContent (see header).
function toolError(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

// ---------------------------------------------------------------------------
// Cross-server pointer engine (chassis v1.1.0, synergy spec
// cross-pointer-and-fleet-key.md). Hard rules, enforced here, not in
// per-server code:
// - AT MOST ONE pointer per result.
// - Fires only on an adjacency trigger whose declarative condition
//   checks out against the payload the server ALREADY produced (no
//   extra upstream call), or on a cap hit (capPointer below).
// - NEVER on a paid-tier result: pointers are a free/keyed-funnel
//   device. Anonymous and free-tier keyed results are eligible; any
//   other verified tier is paid and stays clean.
// - NEVER on error results.
// The line is appended AFTER the source line as its own text block.
// ---------------------------------------------------------------------------

function payloadOf(result) {
  if (result && result.structuredContent) return result.structuredContent;
  try {
    const t = result && result.content && result.content[0] &&
      result.content[0].text;
    return t ? JSON.parse(t) : null;
  } catch { return null; }
}

function fieldOf(payload, path) {
  let cur = payload;
  for (const part of String(path || "").split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

function conditionMet(cond, payload) {
  if (!cond) return false; // no checkable condition, no pointer
  const v = fieldOf(payload, cond.field);
  if (v === undefined || v === null) return false;
  switch (cond.op) {
    case "gt": return typeof v === "number" && v > Number(cond.value);
    case "gte": return typeof v === "number" && v >= Number(cond.value);
    case "eq": return String(v) === String(cond.value);
    case "exists": return true;
    case "contains":
      return Array.isArray(v)
        ? v.map(String).includes(String(cond.value))
        : String(v).includes(String(cond.value));
    default: return false;
  }
}

function renderPointerLine(entry, payload) {
  const tpl = entry.line_template || "";
  const filled = tpl.replace(/\{([a-zA-Z0-9_.]+)\}/g, (m, f) => {
    if (f === "sibling") return entry.sibling_slug;
    const v = fieldOf(payload, f);
    return v === undefined || v === null ? m : String(v);
  });
  return filled.startsWith("Related:") ? filled : "Related: " + filled;
}

// Returns {entry, line} or null. Eligible callers: anonymous, or a
// verified FREE tier key. Paid tiers and everything else: null.
function adjacencyPointer(toolName, result, callCtx) {
  if (!Array.isArray(POINTERS) || !POINTERS.length) return null;
  if (!result || result.isError) return null;
  const tier = callCtx && callCtx.auth && callCtx.auth.tier;
  if (tier && tier !== "free") return null; // paid result stays clean
  const payload = payloadOf(result);
  if (!payload) return null;
  for (const entry of POINTERS) {
    if (!entry || !Array.isArray(entry.trigger_tools)) continue;
    if (!entry.trigger_tools.includes(toolName)) continue;
    if (Array.isArray(entry.triggers) && !entry.triggers.includes("adjacency")) continue;
    if (conditionMet(entry.condition, payload)) {
      return { entry, line: renderPointerLine(entry, payload) };
    }
  }
  return null;
}

// Cap-hit pointer (trigger T2): ONE sibling relevant to the capped
// tool, named inside the cap message. No payload exists on a cap hit,
// so no condition is evaluated; relevance is the trigger_tools match.
function capPointer(toolName) {
  if (!Array.isArray(POINTERS)) return null;
  for (const entry of POINTERS) {
    if (!entry || !Array.isArray(entry.trigger_tools)) continue;
    if (!entry.trigger_tools.includes(toolName)) continue;
    if (Array.isArray(entry.triggers) && !entry.triggers.includes("cap")) continue;
    const line = entry.cap_line || entry.line_template || "";
    if (!line) continue;
    return { entry, line: line.startsWith("Related:") ? line : "Related: " + line };
  }
  return null;
}

const FLEET_KEY_SENTENCE = "One free key, every Fleet server.";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

function envelopeSchema(props, required) {
  return {
    type: "object",
    properties: { ...props, source: { type: "string" } },
    required: [...(required || []), "source"],
    additionalProperties: true,
  };
}

// === TOOLS MODULE PLACEHOLDER (injected by build.py from tools.js) ===
// TOOLS-BEGIN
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

// TOOLS-END
// === TOOLS (per-server) ==============================================
// Each tool: { example, title, description (say exactly when to call
// it and what it returns), inputSchema, outputSchema, annotations,
// async run(args, data, callCtx) }.
// === END TOOLS =======================================================

// Surface profile resolution (chassis v1.2.6). Returns "lite"
// only when this server stamps a lite set AND the request asks
// for it; anything else is the full surface (null).
function requestProfile(ctx) {
  if (!Array.isArray(LITE_TOOLS) || !LITE_TOOLS.length) return null;
  const req = ctx && ctx.request;
  if (!req) return null;
  try {
    if (new URL(req.url).searchParams.get("profile") === "lite") return "lite";
  } catch { /* fall through to the header check */ }
  const h = req.headers && req.headers.get("X-MCP-Profile");
  if (h && h.trim().toLowerCase() === "lite") return "lite";
  return null;
}

function liteAllows(ctx, name) {
  if (requestProfile(ctx) !== "lite") return true;
  return LITE_TOOLS.includes(name);
}

function toolList(profile) {
  return Object.entries(TOOLS)
    .filter(([name]) => profile !== "lite" || !Array.isArray(LITE_TOOLS) || LITE_TOOLS.includes(name))
    .map(([name, t]) => {
    const entry = {
      name,
      title: t.title || name,
      description: t.example ? `${t.description} Example: ${t.example}.` : t.description,
      inputSchema: t.inputSchema,
    };
    if (t.outputSchema) entry.outputSchema = t.outputSchema;
    if (t.annotations) entry.annotations = { ...t.annotations, title: t.title || name };
    return entry;
  });
}

// ---------------------------------------------------------------------------
// Funnel responses (chassis v1.2.5, CTR program W4; spec:
// mcp-fleet/agent-ctr-2026-12-30/FUNNEL.md). Everything in this
// section is inert unless the server's config stamps a FUNNEL
// block. The taste itself is per-server: the tools module may
// define funnelTaste(data, toolName) returning the bounded taste
// object (counts / verdict class / standing summary only, computed
// from the same live data the caller asked about). One taste per
// caller per day; tasteServed is per-isolate in-memory, like the
// cap buckets it rides beside.
// ---------------------------------------------------------------------------

const tasteServed = new Map();

function tasteAlreadyServed(bucketId) {
  const day = todayPT();
  const id = day + "|" + bucketId;
  if (tasteServed.has(id)) return true;
  if (tasteServed.size > 5000) {
    for (const k of tasteServed.keys()) {
      if (!k.startsWith(day + "|")) tasteServed.delete(k);
    }
  }
  tasteServed.set(id, true);
  return false;
}

function funnelNextStep() {
  return {
    action: "get_free_key",
    url: KEY_SIGNUP_URL,
    key_works_on: "all 13 fleet servers",
    keyed_cap_per_day: KEYED_DAILY_CAP,
    how: "Send the key as 'Authorization: Bearer <key>' on later calls.",
  };
}

function funnelPaidPath() {
  if (!FUNNEL || !FUNNEL.paid_path) return null;
  return {
    exists: true,
    summary: FUNNEL.paid_path.summary,
    url: FUNNEL.paid_path.url,
  };
}

// Shape 1: an anonymous cap hit as a normal tool result (a cap is
// a state, not a failure). Returns null when the data layer cannot
// load, so the dispatch falls back to the legacy cap message: the
// funnel must never turn a cap hit into an outage.
async function funnelCapResult(env, name, bucketId) {
  let data = null;
  try { data = await loadData(env); } catch { data = null; }
  if (!data) return null;
  const payload = {
    status: "cap_reached",
    server: REGISTRY_NAME,
    tool: name,
    limit: {
      scope: "anonymous", cap_per_day: ANON_DAILY_CAP,
      resets: "PT midnight",
    },
    next_step: funnelNextStep(),
  };
  const pp = funnelPaidPath();
  if (pp) payload.paid_path = pp;
  if (tasteAlreadyServed(bucketId)) {
    payload.taste_note =
      "The once-a-day taste was already served to this caller today.";
  } else {
    let taste = null, tasteErr = null;
    try {
      taste = (typeof funnelTaste === "function")
        ? await funnelTaste(data, name) : null;
    } catch (e) { tasteErr = e; }
    if (taste) {
      payload.taste = taste;
    } else {
      payload.taste_note = "No taste is available for this server" +
        (tasteErr
          ? `: ${String(tasteErr.message || tasteErr).slice(0, 80)}`
          : ".");
    }
  }
  const full = envelope(payload, data);
  const text =
    `Daily free limit reached on ${SERVER_INFO.name} ` +
    `(${ANON_DAILY_CAP} anonymous calls/day). A free fleet key ` +
    `raises this to ${KEYED_DAILY_CAP.toLocaleString("en-US")}/day: ` +
    `${KEY_SIGNUP_URL}.`;
  return {
    content: [
      { type: "text", text },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Shape 2: a keyRequired tool called without a key. Same envelope
// family as Shape 1; the tool states what it would have returned
// (keyRequiredNote, from its description's answer shape) — a batch
// tool cannot honestly taste without running, so no taste is
// computed here. A declared free sibling rides as try_instead.
function funnelKeyRequiredResult(name, tool, data) {
  const payload = {
    status: "key_required",
    server: REGISTRY_NAME,
    tool: name,
    next_step: funnelNextStep(),
  };
  if (tool.keyRequiredNote) payload.would_return = tool.keyRequiredNote;
  const pp = funnelPaidPath();
  if (pp) payload.paid_path = pp;
  if (tool.keyRequiredFreeSibling) {
    payload.try_instead = tool.keyRequiredFreeSibling;
  }
  const full = envelope(payload, data);
  const text =
    `${name} requires a free fleet key (no key was sent with this ` +
    `call). Get one at ${KEY_SIGNUP_URL} and resend with the key ` +
    `as an 'Authorization: Bearer <key>' header.`;
  return {
    content: [
      { type: "text", text },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Shape 3: attach a tool-declared routing answer to an error
// result. The first text block stays the existing error text
// verbatim; the routing object rides as a second text block (the
// {error, try_instead} shape) and in _meta.try_instead. Error
// results still carry no structuredContent (header rule).
function funnelTryInstead(result, tool, args) {
  if (!FUNNEL || !result || !result.isError) return;
  if (!tool || typeof tool.routeError !== "function") return;
  const first = (result.content && result.content[0] &&
    result.content[0].text) || "";
  let ti = null;
  try { ti = tool.routeError(args || {}, first); } catch { ti = null; }
  if (!ti || !ti.tool) return;
  const block = JSON.stringify({ error: first, try_instead: ti });
  result.content = [...(result.content || []),
    { type: "text", text: block }];
  result._meta = { ...(result._meta || {}), try_instead: ti };
}

// Shape 4: the success footer. The state an agent needs to plan
// its next call (keyed? how much room in this scope?), plus the
// adjacency pointer line as sibling_hint when the pointer engine
// already fired one for this result. Hero tools only (config
// "hero_tools"); never a fleet directory dump.
function funnelFooter(result, name, keyed, ptr) {
  if (!FUNNEL || !result || result.isError) return;
  if (!Array.isArray(FUNNEL.hero_tools) ||
      !FUNNEL.hero_tools.includes(name)) return;
  const fleet = {
    keyed: !!keyed,
    calls_today_scope: keyed
      ? `keyed ${KEYED_DAILY_CAP}/day`
      : `anonymous ${ANON_DAILY_CAP}/day`,
  };
  if (ptr && ptr.line) fleet.sibling_hint = ptr.line;
  result._meta = { ...(result._meta || {}), fleet };
}

// ---------------------------------------------------------------------------
// Paid gate (chassis v1.2.7, paid-gate wave 1). A tool declaring
// paidRequired runs only for a verified paid-tier key. The tier
// ranks are the fleet key store's own table, identical to the one
// the CAH worker gates get_changes with; a tier the table does
// not know ranks 0 and never passes. The denial is a normal tool
// result in the v1.2.5 envelope family (a gate is a state, not a
// failure): status paid_required, the declared price, an
// executable next_step, would_return, an optional try_instead
// free sibling, and an optional bounded taste computed by the
// tool's paidTaste hook. This section is deliberately NOT gated
// on a config funnel block: the funnel shapes are opt-in
// presentation, the paid gate is enforcement.
// ---------------------------------------------------------------------------

const PAID_TIER_RANK = { free: 0, paid: 1, growth: 2, data: 3, license: 4, elevated: 5 };

function isPaidTier(auth) {
  return !!(auth && typeof auth === "object" &&
    (PAID_TIER_RANK[auth.tier] ?? 0) >= PAID_TIER_RANK.paid);
}

function paidNextStep(tool) {
  const step = {
    action: "get_paid_key",
    url: KEY_SIGNUP_URL,
    key_works_on: "all 13 fleet servers",
    how: "Get a paid-tier fleet key (paid, growth, data or license tier) " +
      "at the URL, then resend this call with the key as an " +
      "'Authorization: Bearer <key>' header. A free key raises daily " +
      "call limits but does not unlock paid-tier tools.",
  };
  if (tool && tool.paidPrice) step.price = tool.paidPrice;
  return step;
}

function paidRequiredResult(name, tool, data, taste) {
  const payload = {
    status: "paid_required",
    server: REGISTRY_NAME,
    tool: name,
    next_step: paidNextStep(tool),
  };
  if (tool.paidPrice) payload.price = tool.paidPrice;
  if (tool.paidRequiredNote) payload.would_return = tool.paidRequiredNote;
  if (taste) payload.taste = taste;
  const pp = funnelPaidPath();
  if (pp) payload.paid_path = pp;
  if (tool.paidRequiredFreeSibling) {
    payload.try_instead = tool.paidRequiredFreeSibling;
  }
  const full = envelope(payload, data);
  const priceBit = tool.paidPrice && tool.paidPrice.label
    ? ` (${tool.paidPrice.label})` : "";
  const text =
    `${name} is a paid-tier tool${priceBit}. This call was not run: ` +
    `it needs a fleet key on a paid tier (paid, growth, data or ` +
    `license); no key, a free key, or an unverifiable key does not ` +
    `unlock it. Get a paid-tier key at ${KEY_SIGNUP_URL} and resend ` +
    `with the key as an 'Authorization: Bearer <key>' header.` +
    (taste ? " A free taste is included in this result." : "");
  return {
    content: [
      { type: "text", text },
      { type: "text", text: SOURCE_LINE },
    ],
    structuredContent: full,
  };
}

// Paid-tier surface copy (chassis v1.2.8, wave 1B). The server's
// own summary surfaces (the llms.txt Access section, the trust
// page Access paragraph, the index tier line) name the paid-tier
// tools and their declared prices, and state that a free key does
// not unlock them. The sentence is empty on servers that declare
// no paidRequired tools, so their copy is unchanged.
function paidTierTools() {
  return Object.entries(TOOLS).filter(([, t]) => t && t.paidRequired);
}

function paidTierSentence() {
  const paid = paidTierTools();
  if (!paid.length) return "";
  const list = paid.map(([n, t]) =>
    `${n}${t.paidPrice && t.paidPrice.label
      ? ` (${t.paidPrice.label})` : ""}`).join(", ");
  return `Paid-tier tools on this server: ${list}. Paid-tier tools ` +
    `need a paid-tier fleet key; a free key raises call limits ` +
    `but does not unlock them.`;
}

// ---------------------------------------------------------------------------
// JSON-RPC handling
// ---------------------------------------------------------------------------

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

// ---------------------------------------------------------------------------
// Key funnel (milk-program Lane 2 pattern)
// ---------------------------------------------------------------------------


// Fleet fetch: prefer a Cloudflare service binding (env.<NAME>, no
// public HTTP hop) and fall back to a plain fetch. A Worker fetching
// a *.workers.dev URL gets Cloudflare error 1042, which silently
// degraded the key funnel to anonymous and broke sibling joins
// until 2026-12-28; service bindings are the fix (see
// ~/workspace/mcp-fleet/chassis-1042-fix-2026-12-28/FIX.md).
async function fleetFetch(env, bindingName, url, init) {
  const svc = env && env[bindingName];
  if (svc && typeof svc.fetch === "function") return svc.fetch(url, init);
  return fetch(url, init);
}

async function resolveKey(request, ctx) {
  if (!request) return null;
  const authz = request.headers.get("Authorization") || "";
  const m = authz.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const key = m[1].trim();
  if (!key.startsWith(KEY_PREFIX)) return "invalid";
  if (ctx && ctx.authCache && ctx.authCache.has(key)) return ctx.authCache.get(key);
  let out = null;
  try {
    const res = await fleetFetch(ctx && ctx.env, "API_TIERS", KEY_VERIFY_URL, {
      headers: {
        Authorization: `Bearer ${key}`,
        "User-Agent": `${SERVER_INFO.name}-mcp/1.0 (${MCP_ENDPOINT})`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 200) {
      const body = await res.json().catch(() => null);
      if (body && typeof body.tier === "string") out = { tier: body.tier };
    } else if (res.status === 401 || res.status === 403) {
      out = "invalid";
    } else {
      out = "unreachable";
    }
  } catch {
    out = "unreachable"; // store unreachable: anonymous depth, never an outage
  }
  if (ctx && ctx.authCache) ctx.authCache.set(key, out);
  return out;
}

const ANON_DAILY_CAP = 25;
const KEYED_DAILY_CAP = 1000;
const capBuckets = new Map();

function capExceeded(bucketId, limit) {
  const day = todayPT();
  const id = day + "|" + bucketId;
  let b = capBuckets.get(id);
  if (!b) {
    if (capBuckets.size > 5000) {
      for (const k of capBuckets.keys()) {
        if (!k.startsWith(day + "|")) capBuckets.delete(k);
      }
    }
    b = { count: 0 };
    capBuckets.set(id, b);
  }
  b.count += 1;
  return b.count > limit;
}

function extractBearerKey(request) {
  if (!request) return null;
  const authz = request.headers.get("Authorization") || "";
  const m = authz.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function hashKey(key) {
  const buf = await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

const ANON_CAP_MESSAGE =
  `Daily limit reached for anonymous MCP calls (${ANON_DAILY_CAP} per day). ` +
  "A free API key raises the limit to 1,000 calls per day and works across " +
  `the whole fleet: sign up with your email at ${KEY_SIGNUP_URL} and send ` +
  "the key as an Authorization: Bearer header with your MCP requests. " +
  SOURCE_LINE;

const KEYED_CAP_MESSAGE =
  `Daily limit reached for keyed MCP calls (${KEYED_DAILY_CAP} per day). ` +
  "Your API key has used its 1,000 MCP calls for today. " + SOURCE_LINE;

// Best-effort ToolStats fire-and-forget; a counting failure never
// affects the call.
function statsFire(env, ctx, path) {
  if (!env || !env.TOOL_STATS) return;
  try {
    const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
    const p = stub.fetch("https://tool-stats" + path).catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
  } catch { /* counting is best-effort */ }
}

const METHOD_BUCKETS = [
  "initialize", "tools/list", "tools/call", "ping",
  "resources/list", "resources/read", "prompts/list", "prompts/get",
  "notifications/initialized", "skills/list", "skills/get", "other",
];

// ---------------------------------------------------------------------------
// Agent measurement (chassis v1.2.3, CTR program W1; spec in
// mcp-fleet/agent-ctr-2026-12-30/MEASUREMENT.md). Three event types
// are recorded in the ToolStats DO: initialize (with a fingerprint),
// tools/list, tools/call (with outcome). The fingerprint is a
// SHA-256 over clientInfo name + version + protocolVersion +
// (verified key id | caller IP /24): it identifies an agent
// software setup, never a person, and no raw IP is ever stored (the
// /24 enters only as hash input). Sessions join on the
// Mcp-Session-Id header when the client sends one, else on a hash
// of IP /24 + presented-key hash + user-agent; the join is an
// approximation for stateless clients and the stats read says so
// via field naming, not fine print. Recording is awaited (so a
// session's events land in order) but fail-silent: a measurement
// failure never changes a response.
// ---------------------------------------------------------------------------

const AGENT_CRAWLER_PATTERNS = [
  "fleet-health", "ctr-program-probe", "glama", "registry", "validator",
];

function agentIsCrawler(clientName, ua) {
  const n = String(clientName || "").toLowerCase();
  const u = String(ua || "").toLowerCase();
  return AGENT_CRAWLER_PATTERNS.some((p) => n.includes(p) || u.includes(p));
}

function ipPrefix(ip) {
  const s = String(ip || "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
    return s.split(".").slice(0, 3).join(".") + ".0/24";
  }
  if (s.includes(":")) return s.split(":").slice(0, 3).join(":") + "::/48";
  return "unknown";
}

// Hash of the fleet key as presented (no store verification): used
// only to keep a session's join key stable across its requests.
async function presentedKeyHash(request) {
  const raw = extractBearerKey(request);
  if (!raw || !raw.startsWith(KEY_PREFIX)) return null;
  return hashKey(raw);
}

async function agentJoinKey(request, keyHash) {
  if (!request) return "f:unknown";
  const sid = request.headers.get("Mcp-Session-Id");
  if (sid) return "s:" + (await fleetSha256Hex(sid)).slice(0, 32);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ua = request.headers.get("User-Agent") || "";
  const input = ipPrefix(ip) + "|" + (keyHash || "anon") + "|" + ua.slice(0, 120);
  return "f:" + (await fleetSha256Hex(input)).slice(0, 32);
}

async function agentEvent(env, payload) {
  if (!env || !env.TOOL_STATS) return;
  try {
    const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
    await stub.fetch("https://tool-stats/agent-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch { /* measurement is best-effort; never affects the call */ }
}

async function agentObserveInitialize(env, ctx, params) {
  try {
    const request = ctx && ctx.request;
    if (!request) return;
    const ci = (params && params.clientInfo) || {};
    const name = typeof ci.name === "string" ? ci.name.slice(0, 80) : "";
    const version = typeof ci.version === "string" ? ci.version.slice(0, 40) : "";
    const proto = params && typeof params.protocolVersion === "string"
      ? params.protocolVersion : "";
    const auth = await resolveKey(request, ctx);
    const keyed = !!(auth && typeof auth === "object");
    const pkh = await presentedKeyHash(request);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const identity = keyed && pkh ? "key:" + pkh : "ip:" + ipPrefix(ip);
    const fp = (await fleetSha256Hex(
      [name, version, proto, identity].join("\n"))).slice(0, 32);
    await agentEvent(env, {
      type: "init", fp, family: name || "unknown", keyed,
      crawler: agentIsCrawler(name, request.headers.get("User-Agent")),
      join: await agentJoinKey(request, pkh),
    });
  } catch { /* best-effort */ }
}

async function agentObserveList(env, ctx) {
  try {
    const request = ctx && ctx.request;
    if (!request) return;
    await agentEvent(env, {
      type: "list",
      join: await agentJoinKey(request, await presentedKeyHash(request)),
    });
  } catch { /* best-effort */ }
}

async function agentObserveCall(env, ctx, ok) {
  try {
    const request = ctx && ctx.request;
    if (!request) return;
    await agentEvent(env, {
      type: "call", ok: !!ok,
      join: await agentJoinKey(request, await presentedKeyHash(request)),
    });
  } catch { /* best-effort */ }
}


// ---------------------------------------------------------------------------
// Skills manifest helper. Through chassis v1.2.1 this backed the
// SEP-2640 skills/list + skills/get MCP methods and the skill://
// resources; v1.2.2 removed those MCP methods (method-not-found now)
// after the Claude Connectors Directory rejection, so skillManifest
// is retained only for a possible future re-advertisement (see the
// v1.2.2 note at CHASSIS_VERSION for the two fixes that must land
// first). The live skills surface is the HTTP well-known index
// below (skillsWellKnownIndex), which is unchanged.
// ---------------------------------------------------------------------------

async function fleetSha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function skillManifest() {
  const out = [];
  for (const sk of SKILLS) {
    out.push({
      name: sk.name,
      description: sk.description,
      files: [{
        path: "SKILL.md",
        digest: await fleetSha256Hex(sk.content),
        size: new TextEncoder().encode(sk.content).length,
      }],
    });
  }
  return out;
}

// Agent Skills discovery index (agentskills.io discovery v0.2.0, the
// document skills.sh and the npx skills installer crawl). Entries are
// generated from the same SKILLS stamped into this server, so
// the index can never drift from the served skills; the digest is the
// SHA-256 of the exact SKILL.md bytes served at the entry's url.
async function skillsWellKnownIndex(origin) {
  const out = [];
  for (const sk of SKILLS) {
    out.push({
      name: sk.name,
      description: sk.description,
      type: "skill-md",
      url: `${origin}/.well-known/skills/${sk.name}/SKILL.md`,
      digest: "sha256:" + (await fleetSha256Hex(sk.content)),
    });
  }
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: out,
  };
}

export async function handleRpc(msg, env, ctx) {
  const { id, method, params } = msg || {};
  const isNotification = id === undefined || id === null;

  if (method !== "tools/call") {
    const bucket = METHOD_BUCKETS.includes(method) ? method : "other";
    let path = "/count-method?method=" + encodeURIComponent(bucket);
    if (method === "initialize" && params && params.clientInfo &&
        typeof params.clientInfo.name === "string" && params.clientInfo.name) {
      path += "&client=" + encodeURIComponent(params.clientInfo.name.slice(0, 80));
    }
    statsFire(env, ctx, path);
  }

  switch (method) {
    case "initialize": {
      await agentObserveInitialize(env, ctx, params);
      // Honest versioning: negotiate to the client's version when
      // supported, else our latest supported. Never echo a version
      // this server does not implement.
      const requested = params && params.protocolVersion;
      const negotiated = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : PROTOCOL_VERSION;
      return rpcResult(id, {
        protocolVersion: negotiated,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
        data: await dataBlockSafe(env),
      });
    }
    case "ping":
      return isNotification ? null : rpcResult(id, {});
    case "tools/list":
      await agentObserveList(env, ctx);
      return rpcResult(id, { tools: toolList(requestProfile(ctx)) });
    // v1.2.2: skills/list, skills/get, resources/list,
    // resources/templates/list, resources/read and prompts/* are
    // intentionally NOT handled here. They fall through to the
    // default method-not-found (-32601), the proven-approved shape
    // (see the v1.2.2 note at CHASSIS_VERSION). Skills remain
    // available over HTTP at /.well-known/skills/ only.
    case "tools/call": {
      const name = params && params.name;
      const tool = TOOLS[name];
      if (!tool) {
        statsFire(env, ctx, "/count-method?method=" + encodeURIComponent("tools/call"));
        await agentObserveCall(env, ctx, false);
        return rpcError(id, -32602, `unknown tool: ${name}`);
      }
      if (!liteAllows(ctx, name)) {
        statsFire(env, ctx, "/count-method?method=" + encodeURIComponent("tools/call"));
        await agentObserveCall(env, ctx, false);
        return rpcError(id, -32602, `tool ${name} is not served on the lite profile of this server; connect to the same endpoint without ?profile=lite for the full tool surface`);
      }
      // Funnel: resolve the caller's key (memoized per request). A
      // verified key of ANY tier makes the caller keyed. Invalid or
      // unreachable store = anonymous (fail soft, never an outage).
      const request = ctx && ctx.request;
      const auth = await resolveKey(request, ctx);
      const keyed = !!(auth && typeof auth === "object");
      const rawKey = keyed ? extractBearerKey(request) : null;
      statsFire(env, ctx, "/count?tool=" + encodeURIComponent(name));
      statsFire(env, ctx, "/count-method?method=" + encodeURIComponent("tools/call"));
      statsFire(env, ctx, "/count-auth?kind=" + (keyed ? "keyed" : "anonymous"));
      const ip = (request && request.headers.get("CF-Connecting-IP")) || "unknown";
      const keyHash = keyed && rawKey ? await hashKey(rawKey) : null;
      let capped = false;
      if (keyed && keyHash) {
        capped = capExceeded("key:" + keyHash, KEYED_DAILY_CAP);
      } else {
        capped = capExceeded("ip:" + ip, ANON_DAILY_CAP);
      }
      if (capped) {
        statsFire(env, ctx, "/count-cap");
        // Funnel Shape 1 (v1.2.5, config-gated, anonymous only):
        // the structured cap envelope replaces the plain error
        // text. Any failure inside the funnel falls back to the
        // legacy message below, byte for byte.
        let cappedResult = null;
        if (FUNNEL && !keyed) {
          try {
            cappedResult = await funnelCapResult(env, name, "ip:" + ip);
          } catch { cappedResult = null; }
        }
        if (!cappedResult) {
          let msg = (keyed ? KEYED_CAP_MESSAGE : ANON_CAP_MESSAGE) +
            " " + FLEET_KEY_SENTENCE;
          const cp = capPointer(name);
          if (cp) {
            msg += " " + cp.line;
            statsFire(env, ctx, "/count-pointer?tool=" +
              encodeURIComponent(name) + "&sibling=" +
              encodeURIComponent(cp.entry.sibling_slug));
          }
          cappedResult = toolError(msg);
        }
        await maybeReceipt(env, {
          name, args: params.arguments || {}, result: cappedResult,
          state: "denied", policy: "cap_hit", keyed, auth, keyHash,
        });
        await agentObserveCall(env, ctx, false);
        return rpcResult(id, cappedResult);
      }
      if (keyHash) {
        statsFire(env, ctx, "/count-key?hash=" + encodeURIComponent(keyHash));
      }
      const callCtx = {
        env: env || {},
        auth: keyed ? auth : null,
        authStatus: keyed ? "keyed:" + auth.tier
          : auth === "invalid" ? "invalid_key_ignored"
          : auth === "unreachable" ? "key_store_unreachable_anonymous"
          : "anonymous",
      };
      try {
        const data = await loadData(env);
        // Funnel Shape 2 (v1.2.5, config-gated): a keyRequired tool
        // called without a key gets the key_required envelope
        // instead of running. The tool does not run, so nothing it
        // would have charged for is computed or leaked.
        if (FUNNEL && tool.keyRequired && !keyed) {
          const krResult = funnelKeyRequiredResult(name, tool, data);
          await maybeReceipt(env, {
            name, args: params.arguments || {}, result: krResult,
            state: "denied", policy: "key_required", keyed, auth, keyHash,
          });
          await agentObserveCall(env, ctx, false);
          return rpcResult(id, krResult);
        }
        // Paid gate (v1.2.7): a paidRequired tool runs only for a
        // verified paid-tier key. The tool does not run otherwise,
        // so nothing it would have charged for is computed or
        // leaked; an optional paidTaste hook supplies the bounded
        // free taste that rides inside the envelope. Not gated on
        // FUNNEL: enforcement must not depend on funnel opt-in.
        if (tool.paidRequired && !isPaidTier(auth)) {
          let taste = null;
          if (typeof tool.paidTaste === "function") {
            try {
              taste = await tool.paidTaste(
                params.arguments || {}, data, callCtx);
            } catch { taste = null; }
          }
          const prResult = paidRequiredResult(name, tool, data, taste);
          await maybeReceipt(env, {
            name, args: params.arguments || {}, result: prResult,
            state: "denied", policy: "paid_required", keyed, auth, keyHash,
          });
          await agentObserveCall(env, ctx, false);
          return rpcResult(id, prResult);
        }
        const result = await tool.run(params.arguments || {}, data, callCtx);
        // Funnel Shape 3: routing answer on error results.
        funnelTryInstead(result, tool, params.arguments || {});
        const ptr = adjacencyPointer(name, result, callCtx);
        if (ptr && Array.isArray(result.content)) {
          result.content = [...result.content,
            { type: "text", text: ptr.line }];
          statsFire(env, ctx, "/count-pointer?tool=" +
            encodeURIComponent(name) + "&sibling=" +
            encodeURIComponent(ptr.entry.sibling_slug));
        }
        // Funnel Shape 4: the _meta.fleet state footer on
        // successful hero-tool results.
        funnelFooter(result, name, keyed, ptr);
        await maybeReceipt(env, {
          name, args: params.arguments || {}, result,
          state: result.isError ? "error" : "ok", policy: "allowed",
          keyed, auth, keyHash,
        });
        await agentObserveCall(env, ctx, !result.isError);
        return rpcResult(id, result);
      } catch (e) {
        const errResult = toolError(`tool failed: ${e.message}`);
        funnelTryInstead(errResult, tool, params.arguments || {});
        await maybeReceipt(env, {
          name, args: params.arguments || {}, result: errResult,
          state: "error", policy: "allowed", keyed, auth, keyHash,
        });
        await agentObserveCall(env, ctx, false);
        return rpcResult(id, errResult);
      }
    }
    default:
      if (isNotification) return null;
      return rpcError(id, -32601, `method not found: ${method}`);
  }
}

// ---------------------------------------------------------------------------
// Best-effort free-tier rate limit: per-IP fixed window, per isolate.
// ---------------------------------------------------------------------------

const RATE_LIMIT = 600; // requests per window per IP
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const b = rateBuckets.get(ip);
  if (!b || now - b.start > RATE_WINDOW_MS) {
    rateBuckets.set(ip, { start: now, count: 1 });
    return false;
  }
  b.count += 1;
  return b.count > RATE_LIMIT;
}

// ---------------------------------------------------------------------------
// ToolStats Durable Object: per-tool counts plus per-day maps for
// methods, initialize clientInfo names, the keyed/anonymous split and
// cap hits (35-day rolling window). Plain class (no cloudflare:workers
// import) so this file stays dependency-free and node-importable.
// Read surface: GET /admin/tool-stats (X-Admin-Secret).
// ---------------------------------------------------------------------------

function dayDiff(a, b) {
  // Whole days between two YYYY-MM-DD dates (PT day strings).
  const ms = Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z");
  return Math.round(ms / 86400000);
}

function pruneDays(map) {
  const keys = Object.keys(map).sort();
  while (keys.length > 35) delete map[keys.shift()];
  return map;
}

// Agent-measurement day record (v1.2.3). fpSet holds the day's
// distinct agent fingerprints (capped at 500; beyond the cap the
// day reports fingerprint_cap: true and unique counts stop growing
// while event counts keep counting). families[fam] tracks
// initialize events, unique fingerprints, tools/list events and
// tools/call events attributed through the session join.
function emptyAgentDay() {
  return {
    init: 0, list: 0, firstCall: 0, repeatCall: 0, payoff: 0,
    keyedSessions: 0, crawlerInit: 0, fpSet: [], fpOverflow: false,
    families: {},
  };
}

function agentDayView(d, authBucket) {
  const fams = {};
  for (const [fam, fe] of Object.entries(d.families || {})) {
    fams[fam] = {
      initialize_events: fe.init || 0,
      unique_fingerprints: fe.uniq || 0,
      tools_list_events: fe.list || 0,
      tools_call_events: fe.calls || 0,
    };
  }
  const keyed = (authBucket && authBucket.tools_call_keyed) || 0;
  const anon = (authBucket && authBucket.tools_call_anonymous) || 0;
  return {
    initialize_events: d.init || 0,
    unique_fingerprints: (d.fpSet || []).length,
    fingerprint_cap: d.fpOverflow ? "500+" : null,
    tools_list_events: d.list || 0,
    first_call_sessions: d.firstCall || 0,
    repeat_call_sessions: d.repeatCall || 0,
    payoff_sessions: d.payoff || 0,
    keyed_sessions: d.keyedSessions || 0,
    keyed_share_calls: keyed + anon > 0
      ? Math.round((keyed / (keyed + anon)) * 1000) / 1000 : null,
    crawler_initialize_events: d.crawlerInit || 0,
    by_client_family: fams,
  };
}

export class ToolStats {
  constructor(state, env) {
    this.storage = state.storage;
  }

  async bumpDayMap(key, field) {
    const map = (await this.storage.get(key)) || {};
    const day = todayPT();
    const bucket = map[day] || {};
    bucket[field] = (bucket[field] || 0) + 1;
    map[day] = bucket;
    pruneDays(map);
    await this.storage.put(key, map);
    return bucket[field];
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/count") {
      const tool = String(url.searchParams.get("tool") || "unknown").slice(0, 80);
      const counts = (await this.storage.get("counts")) || {};
      counts[tool] = (counts[tool] || 0) + 1;
      const days = (await this.storage.get("days")) || {};
      const day = todayPT();
      const bucket = days[day] || {};
      bucket[tool] = (bucket[tool] || 0) + 1;
      days[day] = bucket;
      pruneDays(days);
      await this.storage.put("counts", counts);
      await this.storage.put("days", days);
      return Response.json({ ok: true, tool, total: counts[tool] });
    }
    if (url.pathname === "/count-method") {
      const raw = String(url.searchParams.get("method") || "other");
      const method = METHOD_BUCKETS.includes(raw) ? raw : "other";
      const total = await this.bumpDayMap("methodDays", method);
      const client = String(url.searchParams.get("client") || "").slice(0, 80);
      if (client) await this.bumpDayMap("clientDays", client);
      return Response.json({ ok: true, method, total });
    }
    if (url.pathname === "/count-auth") {
      const kind = url.searchParams.get("kind") === "keyed"
        ? "tools_call_keyed" : "tools_call_anonymous";
      const total = await this.bumpDayMap("authDays", kind);
      return Response.json({ ok: true, kind, total });
    }
    if (url.pathname === "/count-cap") {
      const total = await this.bumpDayMap("authDays", "cap_hits");
      return Response.json({ ok: true, kind: "cap_hits", total });
    }
    if (url.pathname === "/count-pointer") {
      // Pointer measurement (v1.1.0): one counter per tool>sibling
      // pair per day. The fleet rollup joins this with first-seen
      // key data on the sibling to compute pointer-to-first-call
      // rates; a pair under 0.5% after 60 days loses its map row.
      const tool = String(url.searchParams.get("tool") || "unknown").slice(0, 80);
      const sibling = String(url.searchParams.get("sibling") || "unknown").slice(0, 80);
      const total = await this.bumpDayMap("pointerDays", tool + ">" + sibling);
      return Response.json({ ok: true, kind: "pointer", total });
    }
    if (url.pathname === "/count-key") {
      // Per-key-hash usage (v1.1.0) for the cross-server key rollup:
      // hash prefix only (32 hex chars of SHA-256, as in the cap
      // buckets), never a raw key. Records first/last day + calls
      // on THIS server; the rollup joins across servers by hash.
      const hash = String(url.searchParams.get("hash") || "").slice(0, 32);
      if (!/^[0-9a-f]{16,32}$/.test(hash)) {
        return Response.json({ ok: false, kind: "key_use" }, { status: 400 });
      }
      const keyUse = (await this.storage.get("keyUse")) || {};
      const day = todayPT();
      const rec = keyUse[hash] || { first: day, last: day, calls: 0 };
      rec.last = day;
      rec.calls += 1;
      keyUse[hash] = rec;
      // Bound storage: drop keys idle over 35 days, then oldest-seen
      // beyond 5,000 keys.
      for (const h of Object.keys(keyUse)) {
        if (dayDiff(keyUse[h].last, day) > 35) delete keyUse[h];
      }
      const hashes = Object.keys(keyUse);
      if (hashes.length > 5000) {
        hashes.sort((a, b) => (keyUse[a].last < keyUse[b].last ? -1 : 1));
        for (const h of hashes.slice(0, hashes.length - 5000)) delete keyUse[h];
      }
      await this.storage.put("keyUse", keyUse);
      return Response.json({ ok: true, kind: "key_use", calls: rec.calls });
    }
    if (url.pathname === "/receipt-reserve") {
      // Assigns prev_hash from the chain head, computes receipt_hash
      // over the canonical body (all fields except receipt_hash and
      // sig), stores the receipt unsigned; the worker signs and
      // attaches via /receipt-attach. Serialized here so concurrent
      // isolates cannot fork the chain.
      let f;
      try { f = await request.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
      if (!f || !f.receipt_id) return Response.json({ ok: false }, { status: 400 });
      const genesis = await receiptGenesis();
      const head = (await this.storage.get("receiptHead")) || genesis;
      const withPrev = { ...f, prev_hash: head };
      const hashBody = { ...withPrev };
      delete hashBody.receipt_hash;
      delete hashBody.sig;
      const hash = await fleetSha256Hex(canonicalJson(hashBody));
      const stored = { ...withPrev, receipt_hash: hash, sig: null };
      const order = (await this.storage.get("receiptOrder")) || [];
      await this.storage.put("receipt:" + f.receipt_id, stored);
      await this.storage.put("receiptByHash:" + hash, f.receipt_id);
      order.push(f.receipt_id);
      while (order.length > 1000) {
        const old = order.shift();
        const oldRec = await this.storage.get("receipt:" + old);
        if (oldRec) await this.storage.delete("receiptByHash:" + oldRec.receipt_hash);
        await this.storage.delete("receipt:" + old);
      }
      await this.storage.put("receiptOrder", order);
      await this.storage.put("receiptHead", hash);
      return Response.json({ ok: true, prev_hash: head, receipt_hash: hash });
    }
    if (url.pathname === "/receipt-attach") {
      let f;
      try { f = await request.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
      if (!f || !f.receipt_id) return Response.json({ ok: false }, { status: 400 });
      const rec = await this.storage.get("receipt:" + f.receipt_id);
      if (!rec) return Response.json({ ok: false }, { status: 404 });
      rec.sig = String(f.sig || "");
      await this.storage.put("receipt:" + f.receipt_id, rec);
      return Response.json({ ok: true });
    }
    if (url.pathname === "/receipt-get") {
      let rec = null;
      const id = url.searchParams.get("id");
      const hash = url.searchParams.get("hash");
      if (id) rec = (await this.storage.get("receipt:" + id)) || null;
      if (!rec && hash) {
        const rid = await this.storage.get("receiptByHash:" + hash);
        if (rid) rec = (await this.storage.get("receipt:" + rid)) || null;
      }
      if (!rec) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, receipt: rec });
    }
    if (url.pathname === "/receipt-head") {
      const genesis = await receiptGenesis();
      const head = (await this.storage.get("receiptHead")) || genesis;
      const order = (await this.storage.get("receiptOrder")) || [];
      return Response.json({ ok: true, head, genesis, count: order.length });
    }
    if (url.pathname === "/agent-event") {
      // Agent measurement (v1.2.3): initialize / tools/list /
      // tools/call session funnel. Sessions live for 2 hours in
      // `agentSessions` (the join window is 30 minutes; the extra
      // slack absorbs clock skew and slow clients) and are pruned
      // on every event. Crawler sessions are tracked so their
      // list/call events can be excluded, but they bump only
      // crawlerInit. A session record created by a list/call event
      // with no prior initialize is a stub (the client connected
      // before this chassis shipped, or never initialized); stubs
      // still count toward first/repeat/payoff when they qualify.
      let f;
      try { f = await request.json(); } catch { return Response.json({ ok: false }, { status: 400 }); }
      if (!f || !["init", "list", "call"].includes(f.type)) {
        return Response.json({ ok: false }, { status: 400 });
      }
      const day = todayPT();
      const now = Date.now();
      const agentDays = (await this.storage.get("agentDays")) || {};
      const d = agentDays[day] || emptyAgentDay();
      if (!Array.isArray(d.fpSet)) d.fpSet = [];
      if (!d.families || typeof d.families !== "object") d.families = {};
      const sessions = (await this.storage.get("agentSessions")) || {};
      for (const k of Object.keys(sessions)) {
        if (now - (sessions[k].t || 0) > 2 * 3600 * 1000) delete sessions[k];
      }
      const join = String(f.join || "").slice(0, 80);
      const getSess = () => {
        if (!join) return null;
        if (!sessions[join]) {
          sessions[join] = {
            t: now, listed: false, calls: 0, fc: false, rc: false,
            payoff: false, crawler: false, fam: null, stub: true,
          };
        }
        return sessions[join];
      };
      if (f.type === "init") {
        const s = getSess();
        if (s) {
          s.t = now; s.stub = false; s.crawler = !!f.crawler;
          s.fam = String(f.family || "unknown").slice(0, 80) || "unknown";
        }
        if (f.crawler) {
          d.crawlerInit += 1;
        } else {
          d.init += 1;
          const fam = String(f.family || "unknown").slice(0, 80) || "unknown";
          const fe = d.families[fam] ||
            (d.families[fam] = { init: 0, uniq: 0, list: 0, calls: 0 });
          fe.init += 1;
          const fp = String(f.fp || "");
          if (fp && !d.fpSet.includes(fp)) {
            if (d.fpSet.length < 500) { d.fpSet.push(fp); fe.uniq += 1; }
            else d.fpOverflow = true;
          }
          if (f.keyed) d.keyedSessions += 1;
        }
      } else if (f.type === "list") {
        const s = getSess();
        if (s) {
          s.t = now; s.listed = true;
          if (!s.crawler) {
            d.list += 1;
            if (s.fam) {
              const fe = d.families[s.fam] ||
                (d.families[s.fam] = { init: 0, uniq: 0, list: 0, calls: 0 });
              fe.list += 1;
            }
          }
        }
      } else if (f.type === "call") {
        const s = getSess();
        if (s) {
          s.t = now;
          if (!s.crawler) {
            if (s.fam) {
              const fe = d.families[s.fam] ||
                (d.families[s.fam] = { init: 0, uniq: 0, list: 0, calls: 0 });
              fe.calls += 1;
            }
            if (s.calls === 0) {
              if (s.listed && !s.fc) { d.firstCall += 1; s.fc = true; }
              if (f.ok && !s.payoff) { d.payoff += 1; s.payoff = true; }
            } else if (s.calls === 1) {
              if (!s.rc) { d.repeatCall += 1; s.rc = true; }
              if (!s.payoff) { d.payoff += 1; s.payoff = true; }
            }
            s.calls += 1;
          }
        }
      }
      agentDays[day] = d;
      pruneDays(agentDays);
      await this.storage.put("agentDays", agentDays);
      await this.storage.put("agentSessions", sessions);
      return Response.json({ ok: true, type: f.type });
    }
    if (url.pathname === "/read") {
      const counts = (await this.storage.get("counts")) || {};
      const days = (await this.storage.get("days")) || {};
      const methodDays = (await this.storage.get("methodDays")) || {};
      const clientDays = (await this.storage.get("clientDays")) || {};
      const authDays = (await this.storage.get("authDays")) || {};
      const pointerDays = (await this.storage.get("pointerDays")) || {};
      const keyUse = (await this.storage.get("keyUse")) || {};
      const agentDaysRaw = (await this.storage.get("agentDays")) || {};
      const today = todayPT();
      const agents = agentDayView(agentDaysRaw[today] || emptyAgentDay(),
        authDays[today] || {});
      const agentsDays = {};
      for (const [day, rec] of Object.entries(agentDaysRaw)) {
        agentsDays[day] = agentDayView(rec, authDays[day] || {});
      }
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      return Response.json({ total, counts, days, methodDays, clientDays, authDays, pointerDays, keyUse, agents, agentsDays, chassis: CHASSIS_VERSION });
    }
    return new Response("not found", { status: 404 });
  }
}

// ---------------------------------------------------------------------------
// Discovery documents (SEP-2127 server card + AI Catalog + llms.txt)
// ---------------------------------------------------------------------------

function serverCard() {
  // SEP-2127 (Final): cards describe remote connectivity only and
  // deliberately exclude primitives — no tools/resources/prompts
  // lists (that was the superseded SEP-1649 draft shape, removed
  // 2026-12-30). Description is the <=100-char registry text.
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: REGISTRY_NAME,
    version: SERVER_INFO.version,
    title: SERVER_INFO.title,
    description: CARD_SHORT_DESCRIPTION || CARD_DESCRIPTION,
    websiteUrl: SERVER_INFO.websiteUrl,
    remotes: [
      {
        type: "streamable-http",
        url: MCP_ENDPOINT,
        supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
      },
    ],
  };
}

function aiCatalog() {
  return {
    specVersion: "1.0",
    entries: [
      {
        identifier: `urn:air:permits-mcp.jzeichner.workers.dev:mcp:${SERVER_INFO.name}`,
        displayName: SERVER_INFO.title,
        type: "application/mcp-server-card+json",
        url: `https://${"permits-mcp.jzeichner.workers.dev"}/server-card`,
      },
    ],
  };
}

function glamaJson() {
  return {
    $schema: "https://glama.ai/mcp/schemas/server.json",
    maintainers: ["ultimatejordan"],
  };
}

function llmsTxt() {
  const lines = [
    `# ${SERVER_INFO.title}`,
    "",
    CARD_DESCRIPTION,
    "",
    `MCP endpoint (Streamable HTTP, JSON-RPC 2.0): ${MCP_ENDPOINT}`,
    `Human page: ${HUMAN_URL}`,
    `Trust page: https://permits-mcp.jzeichner.workers.dev/trust`,
    "",
    "## Tools",
    "",
  ];
  for (const [name, t] of Object.entries(TOOLS)) {
    lines.push(`- ${name}: ${t.title || name}. ${t.description}`);
  }
  lines.push(
    "",
    "## Access",
    "",
    `Anonymous callers get ${ANON_DAILY_CAP} tool calls per day. A free API ` +
    `key raises the limit to ${KEYED_DAILY_CAP} per day. ${FLEET_KEY_SENTENCE} ` +
    `${paidTierSentence() ? paidTierSentence() + " " : ""}` +
    `Sign up at ${KEY_SIGNUP_URL} and send the key as an ` +
    "Authorization: Bearer header.",
    "",
    `Fleet chassis: v${CHASSIS_VERSION}`,
    "",
    SOURCE_LINE,
    "",
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Trust page + audit receipts (chassis v1.2.0). The trust page is
// generated at request time from data the server already holds: its
// config, its live data block, and one live golden-query run shown
// with its source line. No figure on the page is baked.
//
// Receipts implement AUDIT-RECEIPTS-SPEC.md for servers whose config
// sets "receipts": true AND that hold a RECEIPT_SIGNING_KEY secret
// (per-server Ed25519 JWK). One receipt per tools/call outcome
// (ok / error / denied alike), hash-chained through the ToolStats
// Durable Object (the DO assigns prev_hash and receipt_hash, the
// worker signs, the DO stores the signature). A receipting failure
// degrades /health (receipts: "degraded"); it never changes the
// caller's answer. Argument and result CONTENT is never stored:
// hashes only.
// ---------------------------------------------------------------------------

let receiptsDegraded = false;
let receiptKmCache = null;

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function canonicalJson(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(v).sort();
  return "{" + keys.map((k) =>
    JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
}

function uuidv7() {
  const now = Date.now();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[0] = Math.floor(now / 2 ** 40) & 0xff;
  b[1] = Math.floor(now / 2 ** 32) & 0xff;
  b[2] = Math.floor(now / 2 ** 24) & 0xff;
  b[3] = Math.floor(now / 2 ** 16) & 0xff;
  b[4] = Math.floor(now / 2 ** 8) & 0xff;
  b[5] = now & 0xff;
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function b64urlEncode(buf) {
  let s = "";
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function receiptKeyMaterial(env) {
  const raw = env && env.RECEIPT_SIGNING_KEY;
  if (!raw) return null;
  if (receiptKmCache && receiptKmCache.raw === raw) return receiptKmCache;
  try {
    const jwk = typeof raw === "string" ? JSON.parse(raw) : raw;
    const alg = { name: "Ed25519" };
    const privateKey = await crypto.subtle.importKey(
      "jwk", jwk, alg, true, ["sign"]);
    const publicKey = await crypto.subtle.importKey(
      "jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x }, alg, true, ["verify"]);
    const km = {
      raw, privateKey, publicKey,
      kid: jwk.kid || (SERVER_INFO.name + "-1"),
      publicX: jwk.x,
      validFrom: jwk.valid_from || null,
    };
    receiptKmCache = km;
    return km;
  } catch {
    return null;
  }
}

function receiptsLive(env) {
  return !!(RECEIPTS_ENABLED && env && env.RECEIPT_SIGNING_KEY && env.TOOL_STATS);
}

async function receiptGenesis() {
  return fleetSha256Hex("fleet-receipts-genesis:" + REGISTRY_NAME);
}

// Writes one receipt for a finished tools/call. Returns the metadata
// block for the result's _meta, or null when receipts are off or the
// write failed (the failure marks the chain degraded on /health).
async function writeReceipt(env, fields) {
  if (!receiptsLive(env)) return null;
  try {
    const km = await receiptKeyMaterial(env);
    if (!km) { receiptsDegraded = true; return null; }
    const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
    const body = { ...fields, kid: km.kid };
    const res = await stub.fetch("https://tool-stats/receipt-reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) { receiptsDegraded = true; return null; }
    const { receipt_hash } = await res.json();
    const sigBuf = await crypto.subtle.sign(
      { name: "Ed25519" }, km.privateKey,
      new TextEncoder().encode(receipt_hash));
    const sig = b64urlEncode(sigBuf);
    const att = await stub.fetch("https://tool-stats/receipt-attach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ receipt_id: fields.receipt_id, sig }),
    });
    if (!att.ok) { receiptsDegraded = true; return null; }
    return {
      receipt_id: fields.receipt_id,
      receipt_hash,
      kid: km.kid,
      lookup: `https://permits-mcp.jzeichner.workers.dev/receipts/${fields.receipt_id}`,
      verify: `https://permits-mcp.jzeichner.workers.dev/receipts/verify`,
    };
  } catch {
    receiptsDegraded = true;
    return null;
  }
}

// Attaches a receipt to a tools/call result (as result._meta.receipt)
// when receipts are live. Best-effort by design: any failure leaves
// the caller's result untouched and degrades /health instead.
async function maybeReceipt(env, o) {
  if (!RECEIPTS_ENABLED) return;
  try {
    const payload = payloadOf(o.result);
    const fallbackText = (o.result && o.result.content &&
      o.result.content[0] && o.result.content[0].text) || "";
    const resultHash = await fleetSha256Hex(
      canonicalJson(payload !== null ? payload : fallbackText));
    let freshness;
    if (payload && payload.generated_at) {
      freshness = { generated_at: payload.generated_at, data: payload.data || null };
    } else {
      let block = null;
      try { block = await dataBlockSafe(env); } catch { /* stamp only */ }
      freshness = { generated_at: new Date().toISOString(), data: block };
    }
    const meta = await writeReceipt(env, {
      receipt_id: uuidv7(),
      server: REGISTRY_NAME + "@" + SERVER_INFO.version,
      chassis: CHASSIS_VERSION,
      ts: new Date().toISOString(),
      requester_key_id: o.keyHash || "anon",
      auth_tier: o.keyed && o.auth ? o.auth.tier : "anon",
      tool: o.name,
      args_hash: await fleetSha256Hex(canonicalJson(o.args || {})),
      result_state: o.state,
      result_hash: resultHash,
      data_source: SOURCE,
      data_freshness: freshness,
      policy_result: o.policy,
    });
    if (meta) {
      o.result._meta = { ...(o.result._meta || {}), receipt: meta };
    }
  } catch {
    receiptsDegraded = true;
  }
}

async function receiptGetStored(env, id) {
  const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
  const res = await stub.fetch(
    "https://tool-stats/receipt-get?id=" + encodeURIComponent(id));
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body && body.receipt ? body.receipt : null;
}

async function receiptGetByHash(env, hash) {
  const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
  const res = await stub.fetch(
    "https://tool-stats/receipt-get?hash=" + encodeURIComponent(hash));
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body && body.receipt ? body.receipt : null;
}

// POST /receipts/verify: verifies a receipt document the caller
// already holds. Unauthenticated by design (it verifies documents,
// it does not disclose them).
async function receiptVerify(env, receipt) {
  const km = await receiptKeyMaterial(env);
  if (!km) return null;
  const out = {
    receipt_id: receipt && receipt.receipt_id || null,
    valid: false,
    signature_valid: false,
    hash_valid: false,
    stored_hash_matches: null,
    chain_intact_to: null,
    chain_anchor: null,
    stored: false,
  };
  if (!receipt || typeof receipt !== "object" || !receipt.receipt_hash) return out;
  const { receipt_hash, sig, ...rest } = receipt;
  const recomputed = await fleetSha256Hex(canonicalJson(rest));
  out.hash_valid = recomputed === receipt_hash;
  if (sig) {
    try {
      out.signature_valid = await crypto.subtle.verify(
        { name: "Ed25519" }, km.publicKey, b64urlDecode(sig),
        new TextEncoder().encode(receipt_hash));
    } catch { out.signature_valid = false; }
  }
  // Chain walk over the stored copy, link by link, as far as the
  // stored chain reaches.
  const stored = await receiptGetStored(env, receipt.receipt_id);
  if (stored) {
    out.stored = true;
    out.stored_hash_matches = stored.receipt_hash === receipt.receipt_hash;
    const genesis = await receiptGenesis();
    let cur = stored;
    let guard = 0;
    while (cur && guard < 500) {
      guard += 1;
      out.chain_intact_to = cur.receipt_id;
      out.chain_anchor = cur.prev_hash;
      if (cur.prev_hash === genesis) break;
      const prev = await receiptGetByHash(env, cur.prev_hash);
      if (!prev) break;
      cur = prev;
    }
  }
  // A receipt is valid only when the body recomputes to its claimed
  // hash, the signature covers that hash, and (when a stored copy
  // exists) the document is the stored receipt, not an edited copy.
  out.valid = !!(out.hash_valid && out.signature_valid &&
    (!out.stored || out.stored_hash_matches));
  return out;
}

// ---------------------------------------------------------------------------
// Trust page (GET /trust): everything on it is read or run at request
// time. The golden sample is the server's configured golden tool call
// (config "golden": {tool, args}), executed live for this page.
// ---------------------------------------------------------------------------

async function trustPage(env) {
  let data = null;
  try { data = await loadData(env); } catch { data = null; }
  let block = null;
  try { block = data ? dataBlock(data) : await dataBlockSafe(env); }
  catch { block = null; }

  const toolRows = Object.entries(TOOLS).map(([name, t]) => {
    const ex = t.example
      ? `<br>Example call: <code>${escHtml(name)} ${escHtml(t.example)}</code>`
      : "";
    return `<li><strong>${escHtml(name)}</strong>: ${escHtml(t.title || name)}.${ex}</li>`;
  }).join("\n");

  let goldenHtml = "<p>No golden sample is configured for this server.</p>";
  if (GOLDEN && GOLDEN.tool && TOOLS[GOLDEN.tool]) {
    const gTool = TOOLS[GOLDEN.tool];
    try {
      if (gTool.paidRequired) {
        // Paid-tier golden tool (chassis v1.2.8): the sample runs
        // inside the worker, so running the tool here would
        // publish the paid output on a public page, bypassing the
        // dispatch gate. Render the free layer instead: the taste
        // the tool's paidTaste hook returns to anonymous and
        // free-key callers, labeled with the tool's paid price. A
        // paid-tier tool with no taste hook renders the label
        // only; the tool itself never runs for this page.
        const priceBit = gTool.paidPrice && gTool.paidPrice.label
          ? ` (${escHtml(gTool.paidPrice.label)})` : "";
        let tasteHtml = "";
        if (typeof gTool.paidTaste === "function") {
          const taste = await gTool.paidTaste(
            GOLDEN.args || {}, data,
            { env, auth: null, authStatus: "trust_page_sample" });
          if (taste) {
            tasteHtml =
              `<p>The free taste for that call, run live when this ` +
              `page was generated:</p>\n<pre>` +
              `${escHtml(JSON.stringify(taste, null, 2).slice(0, 4000))}</pre>\n`;
          }
        }
        goldenHtml =
          `<p>The sample call for this server is <code>${escHtml(GOLDEN.tool)}</code> ` +
          `with <code>${escHtml(JSON.stringify(GOLDEN.args || {}))}</code>. ` +
          `<code>${escHtml(GOLDEN.tool)}</code> is a paid-tier tool${priceBit} ` +
          `on a paid-tier fleet key, so this page does not publish ` +
          `the full result.</p>\n${tasteHtml}` +
          `<p>${escHtml(SOURCE_LINE)}</p>`;
      } else {
        const result = await gTool.run(
          GOLDEN.args || {}, data,
          { env, auth: null, authStatus: "trust_page_sample" });
        const blocks = (result && result.content) || [];
        const main = blocks[0] && blocks[0].text ? blocks[0].text : "";
        const src = blocks[1] && blocks[1].text ? blocks[1].text : SOURCE_LINE;
        goldenHtml =
          `<p>Tool <code>${escHtml(GOLDEN.tool)}</code> called with ` +
          `<code>${escHtml(JSON.stringify(GOLDEN.args || {}))}</code> when ` +
          `this page was generated:</p>\n<pre>${escHtml(main.slice(0, 4000))}</pre>\n` +
          `<p>${escHtml(src)}</p>`;
      }
    } catch (e) {
      goldenHtml =
        `<p>The sample call (${escHtml(GOLDEN.tool)}) failed when this ` +
        `page was generated: ${escHtml(e.message)}</p>`;
    }
  }

  const receiptsHtml = RECEIPTS_ENABLED
    ? `<p>Receipts are enabled on this server: every tool result carries a ` +
      `<code>receipt_id</code> and <code>receipt_hash</code> in its metadata. ` +
      `Signing keys: <a href="/.well-known/receipt-keys.json">/.well-known/receipt-keys.json</a>. ` +
      `Verify a receipt you hold: POST to <code>/receipts/verify</code>. ` +
      `Look up one of your own receipts: GET <code>/receipts/{receipt_id}</code> ` +
      `with your fleet key.</p>`
    : `<p>Receipts are not enabled on this server.</p>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escHtml(SEO_TITLE || (SERVER_INFO.title + ": trust page"))}</title>
<meta name="description" content="${escHtml(SEO_DESCRIPTION || CARD_DESCRIPTION)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://permits-mcp.jzeichner.workers.dev/trust">
<script type="application/ld+json">${trustJsonLd()}</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 52rem; padding: 0 1rem; line-height: 1.5; }
pre { background: #f4f4f4; padding: 1rem; overflow-x: auto; font-size: 0.85em; }
code { font-size: 0.95em; }
</style>
</head>
<body>
<h1>${escHtml(SERVER_INFO.title)}</h1>
<p>Trust page. Everything on this page is read from the live server or run live when the page is generated. Page generated at ${escHtml(new Date().toISOString())}.</p>

<h2>Server</h2>
<ul>
<li>Registry name: <code>${escHtml(REGISTRY_NAME)}</code></li>
<li>Server version: ${escHtml(SERVER_INFO.version)}. Fleet chassis: v${escHtml(CHASSIS_VERSION)}.</li>
<li>MCP endpoint: <code>${escHtml(MCP_ENDPOINT)}</code></li>
<li>Health: <a href="/health">/health</a> (this page rendering means the server is up).</li>
<li>Server card: <a href="/server-card">/server-card</a>. Agent summary: <a href="/llms.txt">/llms.txt</a>.</li>
</ul>

<h2>Data</h2>
<p>${escHtml(SOURCE_LINE)}</p>
<pre>${escHtml(JSON.stringify(block, null, 2))}</pre>

<h2>Tools and worked examples</h2>
<ul>
${toolRows}
</ul>

<h2>Live sample result</h2>
${goldenHtml}

<h2>Privacy</h2>
<p><a href="/privacy">/privacy</a></p>

<h2>Receipts</h2>
${receiptsHtml}

<h2>Access</h2>
<p>Anonymous callers get ${ANON_DAILY_CAP} tool calls per day. A free API key raises the limit to ${KEYED_DAILY_CAP} per day. ${escHtml(FLEET_KEY_SENTENCE)}${paidTierSentence() ? " " + escHtml(paidTierSentence()) : ""} Sign up at <a href="${escHtml(KEY_SIGNUP_URL)}">${escHtml(KEY_SIGNUP_URL)}</a> and send the key as an Authorization: Bearer header.</p>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=120",
    },
  });
}

// ---------------------------------------------------------------------------
// HTTP entry
// ---------------------------------------------------------------------------

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-Id",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function jsonWithType(payload, contentType, extraHeaders) {
  return new Response(JSON.stringify(payload, null, 2), {
    headers: { "Content-Type": contentType, ...(extraHeaders || {}) },
  });
}

async function indexPayload(env) {
  return {
    name: `${SERVER_INFO.title} — MCP Server`,
    chassis_version: CHASSIS_VERSION,
    description: CARD_DESCRIPTION,
    mcp_endpoint: MCP_ENDPOINT,
    protocol: `MCP over Streamable HTTP (JSON-RPC 2.0), protocols ${SUPPORTED_PROTOCOL_VERSIONS.join(", ")}`,
    tools: Object.keys(TOOLS),
    tier: `free: ${ANON_DAILY_CAP} anonymous tool calls/day, ${KEYED_DAILY_CAP}/day with a free API key${paidTierSentence() ? `; ${paidTierSentence()}` : ""}`,
    server_card: `https://${"permits-mcp.jzeichner.workers.dev"}/server-card`,
    ai_catalog: `https://${"permits-mcp.jzeichner.workers.dev"}/.well-known/ai-catalog.json`,
    llms_txt: `https://${"permits-mcp.jzeichner.workers.dev"}/llms.txt`,
    trust_page: `https://${"permits-mcp.jzeichner.workers.dev"}/trust`,
    receipts: RECEIPTS_ENABLED ? "enabled on this server" : "not enabled on this server",
    human_page: HUMAN_URL,
    data: await dataBlockSafe(env),
  };
}

export default {
  async fetch(request, env, cfCtx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method === "GET" && path === "/admin/tool-stats") {
      // Fleet admin gate: X-Admin-Secret must match the ADMIN_SECRET
      // worker secret. Fails closed when unset.
      const secret = request.headers.get("X-Admin-Secret") || "";
      if (!env.ADMIN_SECRET || secret !== env.ADMIN_SECRET || !env.TOOL_STATS) {
        return withCors(Response.json({ error: "forbidden" }, { status: 403 }));
      }
      const stub = env.TOOL_STATS.get(env.TOOL_STATS.idFromName("global"));
      const res = await stub.fetch("https://tool-stats/read");
      const body = await res.json().catch(() => ({}));
      return withCors(Response.json({
        server: SERVER_INFO.name, version: SERVER_INFO.version,
        chassis: CHASSIS_VERSION, ...body,
      }));
    }
    if (request.method === "GET" && path === "/health") {
      return withCors(Response.json({ ok: true, server: SERVER_INFO.name, version: SERVER_INFO.version, chassis: CHASSIS_VERSION, receipts: !RECEIPTS_ENABLED ? "disabled" : receiptsDegraded ? "degraded" : (env && env.RECEIPT_SIGNING_KEY ? "live" : "absent") }));
    }
    if (request.method === "GET" && (path === "/server-card" || path === "/mcp/server-card")) {
      return withCors(jsonWithType(serverCard(), "application/mcp-server-card+json", {
        "Cache-Control": "public, max-age=3600",
      }));
    }
    if (request.method === "GET" && path === "/.well-known/ai-catalog.json") {
      return withCors(jsonWithType(aiCatalog(), "application/ai-catalog+json", {
        "Cache-Control": "public, max-age=300",
      }));
    }
    if (request.method === "GET" && path === "/.well-known/glama.json") {
      return withCors(jsonWithType(glamaJson(), "application/json", {
        "Cache-Control": "public, max-age=300",
      }));
    }
    if (request.method === "GET" && (path === "/.well-known/skills/index.json" || path === "/.well-known/agent-skills/index.json")) {
      if (!SKILLS.length) return withCors(Response.json({ error: "no skills published" }, { status: 404 }));
      return withCors(Response.json(await skillsWellKnownIndex(url.origin), {
        headers: { "Cache-Control": "public, max-age=300" },
      }));
    }
    const skillMdMatch = /^\/.well-known\/(?:skills|agent-skills)\/([a-z0-9][a-z0-9-]*)\/SKILL\.md$/.exec(path);
    if (request.method === "GET" && skillMdMatch) {
      const sk = SKILLS.find((x) => x.name === skillMdMatch[1]);
      if (!sk) return withCors(Response.json({ error: "unknown skill" }, { status: 404 }));
      return withCors(new Response(sk.content, {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && (path === "/privacy" || path === "/privacy/")) {
      if (!PRIVACY) return withCors(new Response("privacy page not published for this server", { status: 404 }));
      return withCors(new Response(PRIVACY, {
        headers: { "Content-Type": "text/markdown; charset=utf-8" },
      }));
    }
    if (request.method === "GET" && path === "/robots.txt") {
      return withCors(new Response(robotsTxt(), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && path === "/sitemap.xml") {
      return withCors(new Response(sitemapXml(), {
        headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && path === "/.well-known/mcp/server-card.json") {
      if (WELLKNOWN_CARD) {
        return withCors(jsonWithType(WELLKNOWN_CARD, "application/json", {
          "Cache-Control": "public, max-age=3600",
        }));
      }
      return withCors(jsonWithType(serverCard(), "application/mcp-server-card+json", {
        "Cache-Control": "public, max-age=3600",
      }));
    }
    if (request.method === "GET" && path === "/llms.txt") {
      return withCors(new Response(llmsTxt(), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && (path === "/" || path === "/mcp")) {
      return withCors(Response.json(await indexPayload(env || {}), {
        headers: { "Cache-Control": "public, max-age=300" },
      }));
    }
    if (request.method === "GET" && path === "/trust") {
      return withCors(await trustPage(env || {}));
    }
    if (request.method === "GET" && path === "/.well-known/receipt-keys.json") {
      const km = RECEIPTS_ENABLED ? await receiptKeyMaterial(env || {}) : null;
      if (!km) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      return withCors(jsonWithType({
        keys: [{
          kid: km.kid, alg: "Ed25519", public_key: km.publicX,
          valid_from: km.validFrom,
        }],
      }, "application/json", { "Cache-Control": "public, max-age=300" }));
    }
    const receiptIdMatch = /^\/receipts\/([0-9a-fA-F-]{36})$/.exec(path);
    if (request.method === "GET" && receiptIdMatch) {
      if (!receiptsLive(env || {})) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      const rec = await receiptGetStored(env, receiptIdMatch[1]);
      if (!rec) {
        return withCors(Response.json({ error: "receipt not found" }, { status: 404 }));
      }
      // A receipt is evidence about its requester: readable by the
      // fleet key that made the call (hash match) or the operator.
      const adminOk = !!(env.ADMIN_SECRET &&
        (request.headers.get("X-Admin-Secret") || "") === env.ADMIN_SECRET);
      let keyOk = false;
      const rawKey = extractBearerKey(request);
      if (rawKey && rawKey.startsWith(KEY_PREFIX)) {
        keyOk = (await hashKey(rawKey)) === rec.requester_key_id;
      }
      if (!adminOk && !keyOk) {
        return withCors(Response.json({
          error: "forbidden: present the fleet key that made this call, or the admin secret",
        }, { status: 403 }));
      }
      return withCors(Response.json(rec));
    }
    if (request.method === "POST" && path === "/receipts/verify") {
      if (!receiptsLive(env || {})) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      let vbody;
      try { vbody = await request.json(); } catch {
        return withCors(Response.json({ error: "invalid json" }, { status: 400 }));
      }
      const vout = await receiptVerify(env || {}, vbody && vbody.receipt);
      if (!vout) {
        return withCors(Response.json({ error: "receipts not enabled on this server" }, { status: 404 }));
      }
      return withCors(Response.json(vout));
    }
    if (request.method === "POST" && (path === "/" || path === "/mcp")) {
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      if (rateLimited(ip)) {
        return withCors(Response.json(rpcError(null, -32002, "rate limit exceeded (free tier)"), { status: 429 }));
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return withCors(Response.json(rpcError(null, -32700, "parse error"), { status: 400 }));
      }
      const ctx = {
        request,
        env: env || {},
        authCache: new Map(),
        waitUntil: cfCtx && typeof cfCtx.waitUntil === "function"
          ? cfCtx.waitUntil.bind(cfCtx) : null,
      };
      const messages = Array.isArray(body) ? body : [body];
      const responses = [];
      for (const msg of messages) {
        const out = await handleRpc(msg, env || {}, ctx);
        if (out) responses.push(out);
      }
      if (!responses.length) return withCors(new Response(null, { status: 202 }));
      return withCors(Response.json(Array.isArray(body) ? responses : responses[0]));
    }
    return withCors(Response.json({ error: "not found" }, { status: 404 }));
  },
};
