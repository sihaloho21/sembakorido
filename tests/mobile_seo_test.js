const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const fail = (message) => {
  throw new Error(`[mobile-seo] ${message}`);
};
const expect = (condition, message) => {
  if (!condition) fail(message);
};

// --- Homepage meta: honest wording, canonical + Open Graph present once ---
const index = read("index.html");
expect(index.includes("<title>Paket Sembako – Katalog Sembako & Kebutuhan Harian</title>"), "homepage title");
expect(index.includes('<link rel="canonical" href="https://paketsembako.com/">'), "homepage canonical");
for (const tag of ["og:title", "og:description", "og:type", "og:url", "og:image"]) {
  const count = index.split(`property="${tag}"`).length - 1;
  expect(count === 1, `homepage ${tag} appears ${count} times`);
}
expect(index.includes('property="og:image" content="https://paketsembako.com/assets/img/logo-optimized.webp"'), "og:image absolute, existing asset");
const head = index.slice(0, index.indexOf("</head>"));
expect(!/murah|harga terbaik|diskon/i.test(head), "no discount/cheapest claim in homepage head");

// --- Static pages: canonical + OG, exactly once each ---
for (const page of ["cara-belanja.html", "faq.html", "blog.html", "privacy.html", "terms.html", "returns.html", "disclaimer.html"]) {
  const html = read(page);
  const url = `https://paketsembako.com/${page}`;
  expect(html.includes(`<link rel="canonical" href="${url}">`), `${page} canonical`);
  for (const tag of ["og:title", "og:description", "og:type", "og:url", "og:image"]) {
    const count = html.split(`property="${tag}"`).length - 1;
    expect(count === 1, `${page} ${tag} appears ${count} times`);
  }
  expect(html.includes('property="og:image" content="https://paketsembako.com/assets/img/logo-optimized.webp"'), `${page} og:image absolute`);
  expect(/<meta name="description" content="[^"]{20,}">/.test(html), `${page} meta description`);
}

// --- Mobile/overflow CSS (last-loaded homepage layer) ---
const p4 = read("assets/css/homepage-priority-p4.css");
expect(/html,\s*body\s*\{\s*overflow-x:\s*clip;/.test(p4), "page overflow-x clip");
expect(/#katalog\s*\{\s*overflow-x:\s*clip;/.test(p4), "#katalog clips 100vw showcase");
expect(/#category-filters\s*\{[^}]*overflow-x:\s*auto;/.test(p4), "category rail scrolls internally");
expect(/#category-filters \.filter-btn\s*\{[^}]*flex:\s*0 0 auto;[^}]*max-width:\s*none;[^}]*white-space:\s*nowrap;/.test(p4), "chips not shrunk/truncated");
expect(/\.category-scroll-button--left\s*\{\s*left:\s*\.35rem;/.test(p4), "left arrow inside dock");
expect(/\.category-scroll-button--right\s*\{\s*right:\s*\.35rem;/.test(p4), "right arrow inside dock");
expect(/@media \(max-width: 767px\)[\s\S]*\.promo-banner-image\s*\{\s*object-fit:\s*contain;/.test(p4), "mobile banner contain");
expect(/@media \(max-width: 767px\)[\s\S]*\.promo-banner-caption\s*\{\s*position:\s*static;/.test(p4), "mobile caption below banner");
expect(/footer\.bg-slate-900\s*\{\s*padding-bottom:\s*5\.25rem;/.test(p4), "footer clearance for floating button");
expect(/margin-bottom:\s*calc\(6\.75rem \+ env\(safe-area-inset-bottom\)\)/.test(p4), "mobile footer clearance above bottom nav");

// Banner source and minified build stay in sync.
const bannerCss = read("assets/css/promo-banner-carousel.css");
const bannerMin = read("assets/css/promo-banner-carousel.min.css");
expect(bannerCss.includes("object-fit: contain"), "banner source contain");
expect(bannerMin.includes("object-fit:contain"), "banner min contain");
expect(bannerMin.includes("position:static"), "banner min static caption");

// Cache-busting bumped for changed CSS.
expect(index.includes("homepage-priority-p4.min.css?v=20261215e"), "p4 cache-bust");
expect(index.includes("promo-banner-carousel.min.css?v=20261215a"), "banner css cache-bust");

console.log("mobile-seo checks passed");
