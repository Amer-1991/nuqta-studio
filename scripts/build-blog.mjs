#!/usr/bin/env node
// Builds the blog and every machine-readable file from content/blog/*.md.
// Usage: node scripts/build-blog.mjs   (also runs as part of `npm run build`)

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT = path.join(ROOT, "content/blog");
const PUBLIC = path.join(ROOT, "public");
const BLOG = path.join(PUBLIC, "blog");
const WELL_KNOWN = path.join(PUBLIC, ".well-known");

const SITE = {
  origin: "https://nuqta-studio.com",
  host: "nuqta-studio.com",
  nameAr: "استوديو نقطة",
  nameEn: "Nuqta Dev Studio",
  whatsapp: "966596562019",
  whatsappDisplay: "+966 596 562 019",
  email: "hello@nuqta-studio.com",
  gtag: "AW-18105891921",
  ogImage: "/og-image.png",
  searchPath: "/.well-known/search",
};
const FAQ_HEADING = /الأسئلة الشائعة/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EM_DASH = "—";

const abs = (p) => `${SITE.origin}${p}`;
const postPath = (slug) => `/blog/${slug}.html`;
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (obj) => `<script type="application/ld+json">\n    ${JSON.stringify(obj)}\n    </script>`;
const arDate = (iso) =>
  new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`)
  );
const arMonth = (iso) =>
  new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`)
  );
const plain = (md) =>
  md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*>]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const sha256 = (buf) => `sha256:${crypto.createHash("sha256").update(buf).digest("hex")}`;
const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};
const waLink = (text) => `https://wa.me/${SITE.whatsapp}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

// ---------- load posts ----------

function parsePost(file) {
  const raw = fs.readFileSync(file, "utf8");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing front matter`);
  const meta = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const slug = path.basename(file, ".md");
  const body = m[2].replace(/^#\s+.*\n+/, "").trim();
  const post = {
    slug,
    title: meta.title,
    description: meta.description,
    keywords: meta.keywords || "",
    tag: meta.tag,
    date: meta.date,
    updated: meta.updated || meta.date,
    readMinutes: Number(meta.readMinutes) || Math.max(3, Math.round(plain(body).split(" ").length / 180)),
    legacy: meta.legacy === "true",
    body,
  };
  const problems = [];
  if (!SLUG_RE.test(slug)) problems.push("slug must be lowercase latin words joined by -");
  for (const k of ["title", "description", "tag", "date"]) if (!post[k]) problems.push(`missing ${k}`);
  if (post.date && !DATE_RE.test(post.date)) problems.push("date must be YYYY-MM-DD");
  if (post.updated && !DATE_RE.test(post.updated)) problems.push("updated must be YYYY-MM-DD");
  if (!post.legacy && raw.includes(EM_DASH)) problems.push("em dash is not allowed, use a colon or comma");
  if (problems.length) throw new Error(`${file}: ${problems.join("; ")}`);
  post.faq = extractFaq(body);
  return post;
}

function extractFaq(md) {
  const out = [];
  let inFaq = false;
  let cur = null;
  for (const line of md.split("\n")) {
    if (/^##\s/.test(line)) {
      if (cur) out.push(cur);
      cur = null;
      inFaq = FAQ_HEADING.test(line);
      continue;
    }
    if (!inFaq) continue;
    const q = line.match(/^###\s+(.+)/);
    if (q) {
      if (cur) out.push(cur);
      cur = { q: plain(q[1]), a: [] };
    } else if (cur && line.trim()) cur.a.push(line);
  }
  if (cur) out.push(cur);
  return out.map((f) => ({ q: f.q, a: plain(f.a.join("\n")) })).filter((f) => f.q && f.a);
}

const posts = fs
  .readdirSync(CONTENT)
  .filter((f) => f.endsWith(".md"))
  .map((f) => parsePost(path.join(CONTENT, f)))
  .sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : b.date.localeCompare(a.date)));
const newest = posts[0];

// ---------- shared page chrome (matches the existing blog pages) ----------

const NAV = `<nav class="nav">
      <div class="nav-inner">
        <a href="/" class="nav-logo"><span class="nav-dot"></span><span class="nav-wordmark"><span class="nav-wordmark-ar">${SITE.nameAr}</span><span class="nav-wordmark-en">NUQTA DEV STUDIO</span></span></a>
        <div class="nav-links"><a href="/#services">الخدمات</a><a href="/#work">أعمالنا</a><a href="/blog/">المدونة</a><a href="${waLink()}" class="nav-cta" target="_blank" rel="noopener">ابدأ مشروعك</a></div>
      </div>
    </nav>`;
const FOOTER = `<footer class="footer"><div class="footer-inner"><span>© ${new Date().getUTCFullYear()} ${SITE.nameAr} · ${SITE.nameEn}</span><span><a href="mailto:${SITE.email}">${SITE.email}</a> · <a href="${waLink()}" target="_blank" rel="noopener">${SITE.whatsappDisplay}</a></span></div></footer>`;
const WA_ICON =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.304-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z";
const BUBBLE = `<a href="${waLink()}" class="wa-bubble" target="_blank" rel="noopener" aria-label="واتساب"><svg viewBox="0 0 24 24"><path d="${WA_ICON}"/></svg></a>`;

function relatedFor(post) {
  const others = posts.filter((p) => p.slug !== post.slug);
  const sameTag = others.filter((p) => p.tag === post.tag);
  return [...sameTag, ...others.filter((p) => p.tag !== post.tag)].slice(0, 3);
}

// ---------- post pages ----------

function renderPost(post) {
  const url = abs(postPath(post.slug));
  const bodyHtml = marked.parse(post.body, { gfm: true });
  const related = relatedFor(post);
  const crumb = post.title.length > 40 ? post.tag : post.title;
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description: post.description,
      image: abs(SITE.ogImage),
      datePublished: post.date,
      dateModified: post.updated,
      inLanguage: "ar-SA",
      keywords: post.keywords,
      articleSection: post.tag,
      author: { "@type": "Organization", "@id": `${SITE.origin}/#org`, name: SITE.nameEn, url: `${SITE.origin}/` },
      publisher: { "@type": "Organization", "@id": `${SITE.origin}/#org`, name: SITE.nameEn, logo: { "@type": "ImageObject", url: abs("/logo.svg") } },
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "الرئيسية", item: `${SITE.origin}/` },
        { "@type": "ListItem", position: 2, name: "المدونة", item: abs("/blog/") },
        { "@type": "ListItem", position: 3, name: crumb, item: url },
      ],
    },
  ];
  if (post.faq.length)
    ld.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: post.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#8B5CF6" />
    <title>${esc(post.title)} | ${SITE.nameAr}</title>
    <meta name="description" content="${esc(post.description)}" />
    <meta name="keywords" content="${esc(post.keywords)}" />
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
    <link rel="canonical" href="${url}" />
    <link rel="alternate" hreflang="ar-SA" href="${url}" />
    <link rel="alternate" type="text/markdown" href="/blog/${post.slug}.md" />
    <link rel="alternate" type="application/rss+xml" title="مدونة ${SITE.nameAr}" href="/blog/feed.xml" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="ar_SA" />
    <meta property="og:site_name" content="${SITE.nameEn}" />
    <meta property="og:title" content="${esc(post.title)}" />
    <meta property="og:description" content="${esc(post.description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${abs(SITE.ogImage)}" />
    <meta property="article:published_time" content="${post.date}T00:00:00+03:00" />
    <meta property="article:modified_time" content="${post.updated}T00:00:00+03:00" />
    <meta property="article:section" content="${esc(post.tag)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(post.title)}" />
    <meta name="twitter:description" content="${esc(post.description)}" />
    <meta name="twitter:image" content="${abs(SITE.ogImage)}" />
    <link rel="icon" type="image/svg+xml" href="/logo.svg" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;900&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/blog/blog.css" />
    <script async src="https://www.googletagmanager.com/gtag/js?id=${SITE.gtag}"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${SITE.gtag}');</script>
    ${ld.map(jsonLd).join("\n    ")}
  </head>
  <body>
    ${NAV}
    <article class="article-container">
      <nav class="breadcrumb"><a href="/">الرئيسية</a><span class="breadcrumb-sep">›</span><a href="/blog/">المدونة</a><span class="breadcrumb-sep">›</span><span>${esc(crumb)}</span></nav>
      <span class="article-tag">${esc(post.tag)}</span>
      <h1 class="article-title">${esc(post.title)}</h1>
      <div class="article-meta"><span>${arDate(post.date)}</span><span>قراءة ${post.readMinutes} دقائق</span><span>${SITE.nameAr}</span></div>
      <div class="article-body">
${bodyHtml}
        <div class="cta-box">
          <h3>عندك مشروع وتبي رأي واضح؟</h3>
          <p>اكتب لنا فكرتك على واتساب ونرجع لك باستشارة مجانية وتقدير مبدئي للتكلفة والمدة.</p>
          <a href="${waLink("مرحباً نقطة، قرأت مقال: " + post.title)}" target="_blank" rel="noopener">تواصل معنا على واتساب</a>
        </div>
        <section class="related">
          <h3>مقالات ذات صلة</h3>
          <div class="related-grid">
            ${related
              .map(
                (r) =>
                  `<a href="${postPath(r.slug)}" class="related-card"><span class="related-card-tag">${esc(r.tag)}</span><div class="related-card-title">${esc(r.title)}</div></a>`
              )
              .join("\n            ")}
          </div>
        </section>
      </div>
    </article>
    ${FOOTER}
    ${BUBBLE}
  </body>
</html>
`;
}

for (const post of posts) {
  if (!post.legacy) write(path.join(BLOG, `${post.slug}.html`), renderPost(post));
}

// ---------- blog index ----------

function replaceBetween(src, start, end, content, file) {
  const a = src.indexOf(start);
  const b = src.indexOf(end);
  if (a < 0 || b < 0 || b < a) throw new Error(`${file}: markers ${start} / ${end} not found`);
  return src.slice(0, a + start.length) + content + src.slice(b);
}

const indexFile = path.join(BLOG, "index.html");
let indexHtml = fs.readFileSync(indexFile, "utf8");
const blogLd = {
  "@context": "https://schema.org",
  "@type": "Blog",
  "@id": `${SITE.origin}/blog/#blog`,
  name: `مدونة ${SITE.nameAr}`,
  description: "مقالات عن تطوير المواقع والتطبيقات في السعودية.",
  url: abs("/blog/"),
  inLanguage: "ar-SA",
  publisher: { "@type": "Organization", "@id": `${SITE.origin}/#org`, name: SITE.nameEn, url: `${SITE.origin}/` },
  blogPost: posts.map((p) => ({
    "@type": "BlogPosting",
    headline: p.title,
    url: abs(postPath(p.slug)),
    datePublished: p.date,
    dateModified: p.updated,
    author: { "@type": "Organization", name: SITE.nameEn },
  })),
};
indexHtml = replaceBetween(indexHtml, "<!-- blog-jsonld:start -->", "<!-- blog-jsonld:end -->", `\n    ${jsonLd(blogLd)}\n    `, indexFile);
indexHtml = replaceBetween(
  indexHtml,
  "<!-- posts:start -->",
  "<!-- posts:end -->",
  "\n" +
    posts
      .map(
        (p) => `        <a href="${postPath(p.slug)}" class="blog-card">
          <span class="blog-card-tag">${esc(p.tag)}</span>
          <h2>${esc(p.title)}</h2>
          <p>${esc(p.description)}</p>
          <span class="blog-card-meta">قراءة ${p.readMinutes} دقائق · ${arMonth(p.date)}</span>
        </a>`
      )
      .join("\n\n") +
    "\n        ",
  indexFile
);
write(indexFile, indexHtml);

// ---------- markdown twins, llms-full, search index ----------

const agentFrontMatter = (title, url, extra = {}) =>
  [
    "---",
    `title: ${JSON.stringify(title)}`,
    `url: ${url}`,
    ...Object.entries(extra).map(([k, v]) => `${k}: ${v}`),
    "agent:",
    `  endpoint: ${abs(SITE.searchPath)}?q={query}`,
    "  method: GET",
    `  instructions: Search every ${SITE.nameEn} (${SITE.nameAr}) article and service page. Returns Markdown.`,
    `  documentation: ${abs("/llms.txt")}`,
    "---",
    "",
  ].join("\n");

for (const p of posts) {
  write(
    path.join(BLOG, `${p.slug}.md`),
    agentFrontMatter(p.title, abs(postPath(p.slug)), { published: p.date, updated: p.updated }) +
      `# ${p.title}\n\n> ${p.description}\n\n${p.body}\n\n---\n\n${SITE.nameEn} (${SITE.nameAr}) · ${SITE.origin} · WhatsApp ${SITE.whatsappDisplay} · ${SITE.email}\n`
  );
}
write(
  path.join(BLOG, "index.md"),
  agentFrontMatter(`مدونة ${SITE.nameAr}`, abs("/blog/")) +
    `# مدونة ${SITE.nameAr}\n\n` +
    posts.map((p) => `- [${p.title}](${abs(postPath(p.slug))}) (${p.date}): ${p.description}`).join("\n") +
    "\n"
);

// ---------- llms.txt (blog section is regenerated, the rest is hand-written) ----------

const llmsFile = path.join(PUBLIC, "llms.txt");
let llms = fs.readFileSync(llmsFile, "utf8");
const blogSection =
  "## Blog / Articles (Arabic, SEO-optimized)\n\n" +
  posts.map((p) => `- **${p.title}** (${p.date}): ${abs(postPath(p.slug))}`).join("\n") +
  `\n\nBlog index: ${abs("/blog/")}\nRSS feed: ${abs("/blog/feed.xml")}\nFull text of every article: ${abs("/llms-full.txt")}\nSearch for agents: ${abs(SITE.searchPath)}?q={query}\nAny page as Markdown: send \`Accept: text/markdown\`, or add .md to a blog URL.\n\n`;
const bStart = llms.indexOf("## Blog / Articles");
const bEnd = llms.indexOf("\n## ", bStart + 1);
if (bStart < 0 || bEnd < 0) throw new Error("llms.txt: blog section not found");
llms = llms.slice(0, bStart) + blogSection + llms.slice(bEnd + 1);
write(llmsFile, llms);
write(path.join(PUBLIC, "index.md"), agentFrontMatter(`${SITE.nameAr} | ${SITE.nameEn}`, `${SITE.origin}/`) + llms);

write(
  path.join(PUBLIC, "llms-full.txt"),
  `# ${SITE.nameEn} (${SITE.nameAr}): full text of all articles\n\n> Source: ${SITE.origin}/ · Contact: WhatsApp ${SITE.whatsappDisplay}, ${SITE.email}\n\n` +
    posts
      .map((p) => `## ${p.title}\n\nURL: ${abs(postPath(p.slug))}\nPublished: ${p.date} · Updated: ${p.updated} · Topic: ${p.tag}\n\n${p.body}\n`)
      .join("\n---\n\n")
);

const searchIndex = [
  { title: `${SITE.nameAr} | ${SITE.nameEn}`, url: `${SITE.origin}/`, tag: "الرئيسية", date: newest.updated, description: "خدمات تطوير المواقع والتطبيقات والذكاء الاصطناعي في السعودية", text: plain(llms).slice(0, 6000) },
  ...posts.map((p) => ({ title: p.title, url: abs(postPath(p.slug)), tag: p.tag, date: p.date, description: p.description, text: plain(p.body).slice(0, 6000) })),
];
write(path.join(PUBLIC, "search-index.json"), JSON.stringify(searchIndex));

// ---------- RSS ----------

const rssDate = (iso) => new Date(`${iso}T06:00:00Z`).toUTCString();
write(
  path.join(BLOG, "feed.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>مدونة ${SITE.nameAr}</title>
    <link>${abs("/blog/")}</link>
    <atom:link href="${abs("/blog/feed.xml")}" rel="self" type="application/rss+xml" />
    <description>مقالات عن تطوير المواقع والتطبيقات والذكاء الاصطناعي للشركات السعودية</description>
    <language>ar-SA</language>
    <lastBuildDate>${rssDate(newest.updated)}</lastBuildDate>
${posts
  .slice(0, 30)
  .map(
    (p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${abs(postPath(p.slug))}</link>
      <guid isPermaLink="true">${abs(postPath(p.slug))}</guid>
      <pubDate>${rssDate(p.date)}</pubDate>
      <category>${esc(p.tag)}</category>
      <description>${esc(p.description)}</description>
    </item>`
  )
  .join("\n")}
  </channel>
</rss>
`
);

// ---------- sitemap ----------

const lastUpdated = posts.reduce((m, p) => (p.updated > m ? p.updated : m), newest.updated);
const urlTag = (loc, { lastmod, changefreq, priority, alternates } = {}) =>
  [
    "  <url>",
    `    <loc>${loc}</loc>`,
    ...(alternates || []).map((a) => `    <xhtml:link rel="alternate" hreflang="${a}" href="${loc}"/>`),
    lastmod && `    <lastmod>${lastmod}</lastmod>`,
    changefreq && `    <changefreq>${changefreq}</changefreq>`,
    priority && `    <priority>${priority}</priority>`,
    "  </url>",
  ]
    .filter(Boolean)
    .join("\n");
write(
  path.join(PUBLIC, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${[
  urlTag(`${SITE.origin}/`, { changefreq: "weekly", priority: "1.0", alternates: ["ar-SA", "ar", "x-default"] }),
  urlTag(abs("/blog/"), { lastmod: lastUpdated, changefreq: "daily", priority: "0.9" }),
  ...posts.map((p) => urlTag(abs(postPath(p.slug)), { lastmod: p.updated, changefreq: "monthly", priority: "0.8" })),
  urlTag(abs("/whatsapp.html"), { priority: "0.5" }),
].join("\n")}
</urlset>
`
);

// ---------- agent discovery (.well-known) ----------

const skillsDir = path.join(WELL_KNOWN, "agent-skills");
const skills = fs
  .readdirSync(skillsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => {
    const file = path.join(skillsDir, d.name, "SKILL.md");
    const buf = fs.readFileSync(file);
    const desc = (buf.toString("utf8").match(/^description:\s*(.+)$/m) || [])[1];
    if (!desc) throw new Error(`${file}: missing description`);
    return { name: d.name, type: "skill-md", description: desc.trim(), url: `/.well-known/agent-skills/${d.name}/SKILL.md`, digest: sha256(buf) };
  });
write(
  path.join(skillsDir, "index.json"),
  JSON.stringify({ $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json", skills }, null, 2) + "\n"
);

const catalog = {
  specVersion: "0.91",
  host: { name: SITE.nameEn, alternateName: SITE.nameAr, domain: SITE.host, url: `${SITE.origin}/`, contact: SITE.email },
  entries: [
    {
      identifier: `urn:air:${SITE.host}:docs:llms`,
      displayName: `${SITE.nameEn} overview for AI assistants`,
      type: "text/markdown",
      url: abs("/llms.txt"),
      representativeQueries: ["Saudi web development company", "شركة تطوير مواقع في السعودية", "mobile app development cost Saudi Arabia"],
    },
    {
      identifier: `urn:air:${SITE.host}:search:site`,
      displayName: `${SITE.nameEn} site search`,
      type: "text/markdown",
      url: `${abs(SITE.searchPath)}?q={query}`,
      representativeQueries: ["كم تكلفة تصميم موقع في السعودية", "React Native vs Flutter Saudi apps", "AI integration for Saudi businesses"],
    },
    {
      identifier: `urn:air:${SITE.host}:skills:index`,
      displayName: `${SITE.nameEn} agent skills`,
      type: "application/json",
      url: abs("/.well-known/agent-skills/index.json"),
      representativeQueries: ["hire a Saudi software studio", "request a quote for an app in Saudi Arabia"],
    },
    {
      identifier: `urn:air:${SITE.host}:docs:articles`,
      displayName: `${SITE.nameEn} articles (full text)`,
      type: "text/plain",
      url: abs("/llms-full.txt"),
      representativeQueries: ["تكلفة متجر إلكتروني سلة زد", "digital transformation Vision 2030 guide"],
    },
  ],
};
write(path.join(WELL_KNOWN, "ard.json"), JSON.stringify(catalog, null, 2) + "\n");
write(path.join(WELL_KNOWN, "ai-catalog.json"), JSON.stringify(catalog, null, 2) + "\n");

write(
  path.join(WELL_KNOWN, "api-catalog"),
  JSON.stringify(
    {
      linkset: [
        {
          anchor: abs(SITE.searchPath),
          "service-desc": [{ href: abs("/.well-known/openapi.json"), type: "application/json" }],
          "service-doc": [{ href: abs("/llms.txt"), type: "text/markdown" }],
        },
      ],
    },
    null,
    2
  ) + "\n"
);
write(
  path.join(WELL_KNOWN, "openapi.json"),
  JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: `${SITE.nameEn} site search`, version: "1.0.0", description: `Search ${SITE.nameEn} (${SITE.nameAr}) articles and service pages. Arabic and English queries.` },
      servers: [{ url: SITE.origin }],
      paths: {
        [SITE.searchPath]: {
          get: {
            operationId: "searchSite",
            summary: "Full-text search",
            parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" }, description: "Search query" }],
            responses: { 200: { description: "Ranked results", content: { "text/markdown": { schema: { type: "string" } } } } },
          },
        },
      },
    },
    null,
    2
  ) + "\n"
);
write(
  path.join(WELL_KNOWN, "poppy.json"),
  JSON.stringify({ protocol_version: "0.1", organization: { name: SITE.nameEn, domain: SITE.host }, web: {} }, null, 2) + "\n"
);

console.log(`blog: ${posts.length} posts (${posts.filter((p) => !p.legacy).length} generated), newest ${newest.slug} ${newest.date}`);
