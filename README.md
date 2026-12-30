# Permits and Building Code Intelligence MCP Server

Fleet canonical permit-history and inspection-status server. Live Chicago, NYC and Austin permits.

Live at **https://permits-mcp.jzeichner.workers.dev/mcp** (MCP Streamable HTTP). Free read-only tools; a free API key raises limits. Privacy: https://classactionhero.app/privacy/ Support: press@classactionhero.app

Tools: city_coverage, code_requirements, inspection_status, permit_history, permit_search

```json
{
  "mcpServers": {
    "permits": {
      "url": "https://permits-mcp.jzeichner.workers.dev/mcp",
      "type": "streamable-http"
    }
  }
}
```

Registry: `app.classactionhero/permits` v1.0.0, Official MCP Registry status active, read back 2026-12-28 (registry-readback.json in the payer-first program folder).
