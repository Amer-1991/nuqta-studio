// Runs in front of the static site (see wrangler.toml run_worker_first).
// Adds what static hosting cannot: Markdown for agents, site search, discovery headers.

const SEARCH_PATH = "/.well-known/search";
const MAX_RESULTS = 6;
const SNIPPET_CHARS = 280;

const WELL_KNOWN_TYPES = {
  "/.well-known/api-catalog": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
};

function prefersMarkdown(request) {
  const accept = request.headers.get("accept") || "";
  const q = (type) => {
    const part = accept.split(",").find((p) => p.trim().toLowerCase().startsWith(type));
    if (!part) return -1;
    const m = part.match(/;\s*q=([\d.]+)/);
    return m ? Number(m[1]) : 1;
  };
  const md = q("text/markdown");
  return md >= 0 && md >= q("text/html");
}

function markdownTwin(pathname) {
  if (pathname === "/" || pathname === "/index.html") return "/index.md";
  if (pathname === "/blog" || pathname === "/blog/" || pathname === "/blog/index.html") return "/blog/index.md";
  const m = pathname.match(/^\/blog\/([a-z0-9-]+)(\.html)?$/);
  return m ? `/blog/${m[1]}.md` : null;
}

function discoveryLinks(mdPath) {
  return [
    `<${mdPath}>; rel="alternate"; type="text/markdown"`,
    '</llms.txt>; rel="describedby"; type="text/markdown"',
    '</sitemap.xml>; rel="sitemap"; type="application/xml"',
    '</.well-known/api-catalog>; rel="api-catalog"',
    '</.well-known/ai-catalog.json>; rel="ai-catalog"',
    '</.well-known/agent-skills/index.json>; rel="agent-skills"',
    '</blog/feed.xml>; rel="alternate"; type="application/rss+xml"',
  ].join(", ");
}

async function serveMarkdown(request, env, mdPath) {
  const res = await env.ASSETS.fetch(new Request(new URL(mdPath, request.url), { headers: request.headers }));
  if (!res.ok) return null;
  const body = await res.text();
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "x-markdown-tokens": String(Math.ceil(body.length / 4)),
      "cache-control": "public, max-age=300",
      vary: "Accept",
      link: discoveryLinks(mdPath),
    },
  });
}

class HeadInjector {
  constructor(origin, mdPath) {
    this.tags = [
      `<link rel="alternate" type="text/markdown" href="${mdPath}" />`,
      '<link rel="ai-catalog" href="/.well-known/ai-catalog.json" />',
      `<meta name="agent:endpoint" content="${origin}${SEARCH_PATH}?q={query}" />`,
      '<meta name="agent:method" content="GET" />',
      '<meta name="agent:instructions" content="Search Nuqta Dev Studio articles and service pages. Returns Markdown." />',
      `<meta name="agent:documentation" content="${origin}/llms.txt" />`,
    ].join("");
  }
  element(el) {
    el.append(this.tags, { html: true });
  }
}

async function servePage(request, env, mdPath) {
  const res = await env.ASSETS.fetch(request);
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.includes("text/html")) return res;
  const out = new Response(res.body, res);
  out.headers.set("link", discoveryLinks(mdPath));
  out.headers.append("vary", "Accept");
  return new HTMLRewriter().on("head", new HeadInjector(new URL(request.url).origin, mdPath)).transform(out);
}

async function serveWellKnown(request, env, pathname) {
  const res = await env.ASSETS.fetch(request);
  if (!res.ok) return res;
  const out = new Response(res.body, res);
  const type =
    WELL_KNOWN_TYPES[pathname] ||
    (pathname.endsWith(".json") ? "application/json; charset=utf-8" : pathname.endsWith(".md") ? "text/markdown; charset=utf-8" : null);
  if (type) out.headers.set("content-type", type);
  out.headers.set("access-control-allow-origin", "*");
  if (pathname === "/.well-known/api-catalog") out.headers.set("link", '</.well-known/api-catalog>; rel="api-catalog"');
  return out;
}

// ---------- search ----------

const normalize = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ");

const tokens = (s) => [...new Set(normalize(s).split(/\s+/).filter((t) => t.length > 1))].map((t) => (t.startsWith("ال") && t.length > 4 ? t.slice(2) : t));

function count(hay, needle) {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n++;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
}

function snippet(text, terms) {
  const norm = normalize(text);
  const hit = terms.map((t) => norm.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, hit - 80);
  return (start > 0 ? "… " : "") + text.slice(start, start + SNIPPET_CHARS).trim() + " …";
}

async function search(request, env) {
  const url = new URL(request.url);
  let query = url.searchParams.get("q") || "";
  if (!query && request.method === "QUERY") query = (await request.text()).trim();
  const headers = {
    "content-type": "text/markdown; charset=utf-8",
    "accept-query": "text/plain",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=300",
  };
  if (!query) {
    return new Response(
      `# Search results for: (empty query)\n\nUse \`${url.origin}${SEARCH_PATH}?q={query}\` with Arabic or English words, for example \`?q=تكلفة تطبيق\`.\n`,
      { headers }
    );
  }
  const res = await env.ASSETS.fetch(new Request(new URL("/search-index.json", request.url)));
  const docs = await res.json();
  const terms = tokens(query);
  const ranked = docs
    .map((d) => {
      const title = normalize(d.title);
      const desc = normalize(d.description);
      const tag = normalize(d.tag);
      const text = normalize(d.text);
      let score = 0;
      for (const t of terms) score += count(title, t) * 6 + count(desc, t) * 3 + count(tag, t) * 3 + Math.min(count(text, t), 10);
      return { d, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS);

  const lines = [`# Search results for: ${query}`, ""];
  if (!ranked.length) lines.push(`No matches. Browse all articles: ${url.origin}/blog/ or read ${url.origin}/llms.txt`);
  ranked.forEach(({ d }, i) => {
    lines.push(`## ${i + 1}. [${d.title}](${d.url})`, "", `${d.tag} · ${d.date}`, "", d.description, "", `> ${snippet(d.text, terms)}`, "", `Markdown: ${d.url.replace(/\.html$/, ".md")}`, "");
  });
  return new Response(lines.join("\n"), { headers });
}

// Canonical URLs keep ".html" (sitemap, canonical tags, backlinks). The assets layer would
// 307 them to the extensionless path, so serve .html directly and 301 the other variants.
function canonicalRedirect(url) {
  const { pathname, search, origin } = url;
  if (pathname === "/index.html") return `${origin}/${search}`;
  if (pathname === "/blog" || pathname === "/blog/index.html") return `${origin}/blog/${search}`;
  if (/^\/(blog\/[a-z0-9-]+|whatsapp)$/.test(pathname)) return `${origin}${pathname}.html${search}`;
  return null;
}

function assetRequest(request, url) {
  if (!url.pathname.endsWith(".html")) return request;
  const target = new URL(url);
  target.pathname = url.pathname.slice(0, -".html".length);
  return new Request(target, request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === SEARCH_PATH) return search(request, env);
    if (pathname.startsWith("/.well-known/")) return serveWellKnown(request, env, pathname);

    const redirect = canonicalRedirect(url);
    if (redirect) return Response.redirect(redirect, 301);

    const mdPath = markdownTwin(pathname);
    if (mdPath && prefersMarkdown(request)) {
      const md = await serveMarkdown(request, env, mdPath);
      if (md) return md;
    }
    const assetReq = assetRequest(request, url);
    return mdPath ? servePage(assetReq, env, mdPath) : env.ASSETS.fetch(assetReq);
  },
};
