import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

// Run from the client root to export Open Graph cards from the site's fonts and photographs.
const asset = (file, mime) => `data:${mime};base64,${readFileSync(file).toString('base64')}`;
const inter = style => asset(`src/fonts/inter/inter-${style}.woff2`, 'font/woff2');
const brand = asset('assets/images/header/logo.svg', 'image/svg+xml');
const pictures = {
    bowl: 'products/salmon-bowl',
    granola: 'products/granola',
    soup: 'meals/lunch-soup',
    salad: 'products/chicken-avocado-salad',
    yogurt: 'products/greek-yogurt',
};
const img = key => asset(`assets/images/stubs/${pictures[key]}-photo.webp`, 'image/webp');
const topics = {
    home: ['bowl', 'salad'],
    'day-plan': ['salad', 'soup'],
    batch: ['soup', 'salad'],
    shopping: ['bowl', 'soup'],
    pricing: ['salad', 'bowl'],
    about: ['yogurt', 'salad'],
    contact: ['soup', 'yogurt'],
    privacy: ['yogurt', 'soup'],
    terms: ['salad', 'yogurt'],
    refund: ['bowl', 'yogurt'],
    protein: ['salad', 'soup'],
    macros: ['yogurt', 'granola'],
    journal: ['soup', 'bowl'],
    snacks: ['granola', 'yogurt'],
    daily: ['salad', 'granola'],
    weight: ['yogurt', 'salad'],
    week: ['soup', 'salad'],
    diary: ['yogurt', 'salad'],
    calories: ['bowl', 'yogurt'],
    planning: ['soup', 'bowl'],
    recognition: ['salad', 'soup'],
    progress: ['bowl', 'salad'],
    'first-entry': ['yogurt', 'bowl'],
    'recipe-guide': ['soup', 'salad'],
    recipes: ['salad', 'yogurt'],
    timer: ['yogurt', 'soup'],
    sharing: ['salad', 'bowl'],
};
const browser = await chromium.launch();
try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    for (const lang of ['en', 'ru']) {
        const headlines = JSON.parse(readFileSync(`assets/i18n/${lang}/seo.json`, 'utf8')).PUBLIC_SHARE;
        for (const [theme, [large, small]] of Object.entries(topics)) {
            await page.setContent(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
                @font-face{font-family:Inter;src:url(${inter('latin')});font-weight:100 900}
                @font-face{font-family:Inter;src:url(${inter('cyrillic')});font-weight:100 900;unicode-range:U+0400-04FF}
                body{font:600 34px Inter;margin:0;background:radial-gradient(ellipse at 83% 100%,#b5e7dc,transparent 59%),linear-gradient(108deg,#fffdf6,#eef4ff);color:#101c33;overflow:hidden}
                header{display:flex;gap:16px;align-items:center;position:absolute;top:66px;left:76px;letter-spacing:-1.6px}
                header img{width:56px;border-radius:13px}
                h1{position:absolute;left:76px;top:166px;max-width:550px;height:292px;display:flex;flex-direction:column;justify-content:center;font-size:76px;font-weight:700;line-height:1.04;letter-spacing:-3.6px;margin:0}
                b{color:#1e4dce;font-weight:inherit}
                footer{position:absolute;bottom:65px;left:77px;color:#107469;font-size:24px;display:flex;align-items:center;gap:14px}
                footer:before{content:'';height:3px;width:48px;background:currentColor}
                .food{position:absolute;object-fit:cover;box-shadow:0 15px 55px #12396825;border:12px solid white}
                .main{top:56px;right:52px;width:458px;height:481px;border-radius:50px;transform:rotate(5deg)}
                .extra{right:390px;bottom:40px;width:206px;height:191px;border-width:10px;border-radius:36px;transform:rotate(-7deg)}
            </style><header><img src="${brand}">Food Diary</header><h1><span></span><b></b></h1><footer>fooddiary.club</footer>
            <img class="food main" alt="" src="${img(large)}"><img class="food extra" alt="" src="${img(small)}"></html>`);
            await page.evaluate(
                async ([first, accent]) => {
                    const heading = globalThis.document.querySelector('h1');
                    heading.firstElementChild.textContent = first;
                    heading.lastElementChild.textContent = accent;
                    await globalThis.document.fonts.ready;
                    await Promise.all([...globalThis.document.images].map(picture => picture.decode()));
                    for (let size = 76; size >= 54; size -= 2) {
                        heading.style.fontSize = size + 'px';
                        if (heading.scrollWidth <= 546 && heading.scrollHeight <= 292) return;
                    }
                    throw new Error('Share card text overflows');
                },
                [headlines[theme].TITLE, headlines[theme].ACCENT],
            );
            await page.screenshot({ type: 'jpeg', quality: 90, path: `assets/images/seo/${theme}-${lang}.jpg` });
        }
    }
} finally {
    await browser.close();
}
