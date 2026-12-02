# استوديو نقطة | Nuqta Dev Studio

موقع **استوديو نقطة**: استوديو تطوير برمجيات في السعودية يبني المواقع، المتاجر الإلكترونية، تطبيقات الجوال، منصات SaaS، وحلول الذكاء الاصطناعي والأتمتة للشركات.

Website of **Nuqta Dev Studio**, a software development studio in Saudi Arabia building websites, online stores, iOS and Android apps, SaaS platforms, and AI and automation for businesses in Riyadh, Jeddah, Dammam and across the GCC.

- الموقع: https://nuqta-studio.com/
- المدونة: https://nuqta-studio.com/blog/
- للمساعدات الذكية: https://nuqta-studio.com/llms.txt
- واتساب: https://wa.me/966596562019
- البريد: hello@nuqta-studio.com

## Stack

React 18, TypeScript, Vite, Tailwind CSS, Framer Motion. Hosted on Cloudflare Workers with static assets; every push to `main` deploys.

## Development

```bash
npm install
npm run dev          # local site
npm run build        # blog + client build + homepage prerender
npx wrangler dev     # run the production Worker locally on the built site
```

## How the site is put together

| Path | What it is |
|---|---|
| `src/` | Homepage (React). Prerendered to static HTML at build time by `scripts/prerender.mjs`. |
| `content/blog/*.md` | Blog articles. One markdown file per article with front matter. |
| `scripts/build-blog.mjs` | Builds article pages, blog index, sitemap, RSS, `llms.txt` article list, `llms-full.txt`, search index and `.well-known` discovery files. |
| `worker/index.js` | Serves Markdown to AI agents (`Accept: text/markdown`), site search at `/.well-known/search`, discovery headers, canonical redirects. |
| `scripts/indexnow-submit.mjs` | Pings Bing and other IndexNow engines; runs from GitHub Actions on every blog push. |
| `scripts/seo-*.mjs`, `scripts/daily-bot.mjs` | Daily Search Console and Bing report, see `SEO_BOT_SETUP.md`. |

## Adding an article

1. Create `content/blog/<slug>.md` (slug in lowercase English words joined by `-`):

   ```markdown
   ---
   title: عنوان المقال
   description: وصف من 120 إلى 160 حرفاً
   keywords: كلمة, كلمة
   tag: تصنيف قصير
   date: 2026-12-02
   ---
   ## أول عنوان فرعي
   ...
   ## الأسئلة الشائعة
   ### سؤال؟
   جواب.
   ```

2. Run `npm run blog:build`, then commit and push. The FAQ section becomes FAQPage structured data automatically.
