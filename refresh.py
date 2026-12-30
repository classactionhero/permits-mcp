#!/usr/bin/env python3
"""Freshness and health probe for permits-mcp.

The Worker queries Socrata live at call time, so there is no local
dataset to refresh. This script is the freshness contract: it probes
every dataset for row count and max issue date, writes freshness.json
beside this file, and appends one line to refresh.log.
"""
import json
import os
import urllib.request
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "permits-mcp-refresh/1.0"}

DATASETS = [
    ("chicago", "data.cityofchicago.org", "ydr8-5enu", "Building Permits", "issue_date"),
    ("chicago", "data.cityofchicago.org", "22u3-xenr", "Building Violations", "violation_date"),
    ("nyc", "data.cityofnewyork.us", "ipu4-2q9a", "DOB Permit Issuance", "dobrundate"),
    ("nyc", "data.cityofnewyork.us", "ic3t-wcy2", "DOB Job Application Filings", "dobrundate"),
    ("austin", "data.austintexas.gov", "3syk-w9eu", "Issued Construction Permits", "issue_date"),
]


def get(url, timeout=120):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode())


def main():
    out = {"probed_at": datetime.now(timezone.utc).isoformat(), "mode": "live-query worker; this probe is the freshness contract", "datasets": []}
    for city, domain, did, name, date_field in DATASETS:
        entry = {"city": city, "domain": domain, "id": did, "name": name}
        try:
            rows = get(f"https://{domain}/resource/{did}.json?$select=count(*),max({date_field})")
            entry["count"] = int(rows[0]["count"]) if rows else None
            entry["max_date_field"] = date_field
            entry["max_date"] = rows[0].get(f"max_{date_field}") if rows else None
            entry["ok"] = True
        except Exception as e:
            entry["ok"] = False
            entry["error"] = str(e)
        out["datasets"].append(entry)
        print(city, did, entry.get("count"), entry.get("max_date"), entry["ok"], flush=True)
    with open(os.path.join(HERE, "freshness.json"), "w") as f:
        json.dump(out, f, indent=2)
    with open(os.path.join(HERE, "refresh.log"), "a") as f:
        f.write(json.dumps(out) + "\n")
    print("wrote freshness.json")


if __name__ == "__main__":
    main()
