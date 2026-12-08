#!/usr/bin/env node
/**
 * Ask Google to crawl pages through the Indexing API (no browser, no sign-in).
 * The service account must be an Owner of the Search Console property, otherwise Google
 * answers 403 "Failed to verify the URL ownership".
 *
 * Usage:
 *   node scripts/google-request-indexing.mjs <url>...   # the given URLs
 *   node scripts/google-request-indexing.mjs --pending  # every sitemap URL Google has not indexed yet
 *
 * Credentials: same as scripts/google-index-status.mjs
 *   GSC_SERVICE_ACCOUNT_JSON (JSON string) or GSC_SERVICE_ACCOUNT_FILE (path, defaults to the shared local key).
 * Never prints the key. Exits 1 if any request fails.
 */
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const DEFAULT_KEY_FILE = "/Users/capitalcloud/Documents/AI/.google-indexing-sa.json";
const SCOPE = "https://www.googleapis.com/auth/indexing";
const PUBLISH_API = "https://indexing.googleapis.com/v3/urlNotifications:publish";
const DAILY_LIMIT = 200;
const STATUS_SCRIPT = fileURLToPath(new URL("./google-index-status.mjs", import.meta.url));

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

const args = process.argv.slice(2);
const urls = args.includes("--pending")
  ? execFileSync(process.execPath, [STATUS_SCRIPT, "--pending"], { encoding: "utf8" }).split("\n").filter(Boolean)
  : args;

if (urls.length === 0) {
  console.log("Nothing to request: every sitemap URL is indexed.");
  process.exit(0);
}

const token = await accessToken();
let failed = 0;
for (const url of urls.slice(0, DAILY_LIMIT)) {
  const res = await fetch(PUBLISH_API, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, type: "URL_UPDATED" }),
  });
  if (res.ok) {
    console.log(`requested  ${url}`);
  } else {
    failed += 1;
    const message = (await res.json().catch(() => ({}))).error?.message ?? res.statusText;
    console.log(`FAILED     ${url}  (${res.status} ${message})`);
  }
}
console.log(`\n${urls.length - failed}/${urls.length} requested`);
process.exit(failed ? 1 : 0);
