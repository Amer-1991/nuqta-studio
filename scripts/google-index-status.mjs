#!/usr/bin/env node
/**
 * Google index status for every URL in the live sitemap, read through the Search Console
 * URL Inspection API. Used by the daily routine to decide which pages to send through
 * "Request indexing" in Search Console (Google offers no API for that on normal pages).
 *
 * Usage:
 *   node scripts/google-index-status.mjs           # table of every sitemap URL
 *   node scripts/google-index-status.mjs --pending # only URLs Google has not indexed, newest first, one per line
 *
 * Credentials: a service account that is a user of the Search Console property.
 *   GSC_SERVICE_ACCOUNT_JSON  the key as a JSON string (GitHub Actions), or
 *   GSC_SERVICE_ACCOUNT_FILE  path to the key file (defaults to the shared local key below).
 * Read only. Never prints the key.
 */
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";

const ORIGIN = "https://nuqta-studio.com";
const PROPERTY = "sc-domain:nuqta-studio.com";
const SITEMAP = `${ORIGIN}/sitemap.xml`;
const DEFAULT_KEY_FILE = "/Users/capitalcloud/Documents/AI/.google-indexing-sa.json";
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const INSPECT_API = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const INDEXED_VERDICT = "PASS";

const pendingOnly = process.argv.includes("--pending");

function loadKey() {
  if (process.env.GSC_SERVICE_ACCOUNT_JSON) return JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON);
  return JSON.parse(readFileSync(process.env.GSC_SERVICE_ACCOUNT_FILE ?? DEFAULT_KEY_FILE, "utf8"));
}

async function accessToken() {
  const sa = loadKey();
  const b64url = (x) => Buffer.from(x).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri, iat: now, exp: now + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${head}.${claims}`).sign(sa.private_key, "base64url");
  const res = await fetch(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${signature}` }),
  });
  if (!res.ok) throw new Error(`Google token request failed: ${res.status}`);
  return (await res.json()).access_token;
}

async function sitemapEntries() {
  const xml = await (await fetch(SITEMAP)).text();
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, block]) => ({
    url: block.match(/<loc>([^<]+)<\/loc>/)?.[1],
    lastmod: block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1] ?? "",
  })).filter((e) => e.url);
}

async function inspect(token, url) {
  const res = await fetch(INSPECT_API, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ inspectionUrl: url, siteUrl: PROPERTY }),
  });
  if (!res.ok) throw new Error(`Inspect ${url} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).inspectionResult?.indexStatusResult ?? {};
}

const token = await accessToken();
const entries = await sitemapEntries();
const rows = await Promise.all(entries.map(async (entry) => {
  const status = await inspect(token, entry.url);
  return { ...entry, indexed: status.verdict === INDEXED_VERDICT, state: status.coverageState ?? "unknown" };
}));

if (pendingOnly) {
  rows
    .filter((r) => !r.indexed)
    .sort((a, b) => b.lastmod.localeCompare(a.lastmod))
    .forEach((r) => console.log(r.url));
} else {
  rows.forEach((r) => console.log(`${r.indexed ? "indexed  " : "PENDING  "} ${r.state.padEnd(36)} ${r.url}`));
  console.log(`\n${rows.filter((r) => r.indexed).length}/${rows.length} indexed`);
}
