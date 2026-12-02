#!/usr/bin/env node
// Puts the server-rendered homepage into dist/index.html so crawlers that do not run
// JavaScript (GPTBot, ClaudeBot, PerplexityBot, most AI agents) see the full page.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexFile = path.join(ROOT, "dist/index.html");
const serverEntry = path.join(ROOT, "dist-ssr/entry-server.js");
const EMPTY_ROOT = '<div id="root"></div>';

const { render } = await import(pathToFileURL(serverEntry).href);
const appHtml = render();
const html = fs.readFileSync(indexFile, "utf8");
if (!html.includes(EMPTY_ROOT)) throw new Error("dist/index.html: empty root element not found");

fs.writeFileSync(indexFile, html.replace(EMPTY_ROOT, `<div id="root">${appHtml}</div>`));
fs.rmSync(path.join(ROOT, "dist-ssr"), { recursive: true, force: true });

const words = appHtml.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
console.log(`prerender: homepage has ${words} words of static HTML`);
