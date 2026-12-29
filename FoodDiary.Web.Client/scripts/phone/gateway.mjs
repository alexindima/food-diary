import { createHash, randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { createProxyServer } from 'httpxy';
import { renderSVG } from 'uqr';

export const host = 'dev.fooddiary.club';
export const origin = 'https://' + host;
export const localHost = '127.0.0.1:4217';
const cookie = '__Host-fd-preview';
const lifetime = 90 * 24 * 60 * 60;
const nonce = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');

// Android may fetch install metadata without browser cookies. Never proxy anonymous paths.
const installFiles = new Map(
    ['manifest.webmanifest', 'pwa/local-192.png', 'pwa/local-512.png', 'pwa/app-icon-180x180.png', 'images/header/logo.svg'].map(name => [
        '/assets/' + name,
        readFileSync(new URL('../../src/phone/' + name, import.meta.url)),
    ]),
);

function page(res, status, content, script = '') {
    const id = nonce();
    res.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': `default-src 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'; script-src 'nonce-${id}'; connect-src 'self'`,
        'Referrer-Policy': 'no-referrer',
    });
    res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Food Diary Local</title>
        <style>
            body{margin:0;background:#fff8f1;color:#312317;display:grid;min-height:100dvh;place-items:center;font:18px/1.5 system-ui;text-align:center}
            main{max-width:27rem;padding:1.5rem} h1{font-size:1.65em;margin:0}
            svg{width:min(78vw,340px);height:auto;display:block;margin:1.5rem auto;border-radius:1rem}
            a{color:#9c3d09} p{margin:.8em 0}
            strong,input{font:700 1.6rem monospace;letter-spacing:.14em}
            input,button{display:block;margin:.75rem auto;border-radius:.75rem;padding:.7rem;border:1px solid #af896a}
            input{width:9rem;text-align:center}button{background:#9c3d09;color:white;font:inherit;padding:.7rem 2rem}
            [role=alert]{color:#982b18;font-size:.9rem}
        </style>
        <main><h1>Food Diary Local</h1>${content}</main>
        <script nonce="${id}">${script}</script>`);
}

function launchPage(res, ru, resume) {
    const instruction = ru
        ? 'На компьютере откройте или обновите страницу http://127.0.0.1:4217 и введите здесь код под QR-кодом.'
        : 'Open or refresh http://127.0.0.1:4217 on your computer and enter the code below the QR code.';
    const error = ru ? 'Проверьте код или обновите страницу на компьютере.' : 'Check the code or refresh the page on your computer.';
    page(
        res,
        403,
        `
        <form hidden>
            <p>${instruction}</p>
            <input aria-label="${ru ? 'Код' : 'Code'}" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="one-time-code" placeholder="000000">
            <button>${ru ? 'Подключить' : 'Connect'}</button>
            <p role="alert" hidden>${error}</p>
        </form>`,
        `
        const form = document.querySelector('form');
        const button = form.querySelector('button');
        form.onsubmit = async event => {
            event.preventDefault();
            button.disabled = true;
            try {
                const res = await fetch('/__pair', {method:'POST',headers:{'x-pair-code':form.querySelector('input').value}});
                if (res.status === 204) return location.replace('/');
            } catch {}
            form.querySelector('[role=alert]').hidden = false;
            button.disabled = false;
        };
        async function launch() {
            if (${resume} && !history.state?.resumed) {
                try {
                    const res = await fetch('/__pair/resume', {method:'POST'});
                    if (res.status === 204) {
                        history.replaceState({resumed:true}, '');
                        return location.reload();
                    }
                } catch {}
            }
            form.hidden = false;
        }
        launch();
    `,
    );
}

// The first top-level GET from an Android launcher may omit a Strict cookie.
// Keep the original device expiry when migrating an already paired browser.
function accept(res, ticket, seconds) {
    res.writeHead(204, {
        'Set-Cookie': `${cookie}=${ticket}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`,
    }).end();
}

function paired(req, devices) {
    const cookies = (req.headers.cookie ?? '').split(/;\s*/);
    const ticket = cookies.find(value => value.startsWith(cookie + '='));
    if (!ticket || !(devices[digest(ticket.slice(cookie.length + 1))] > Date.now())) return false;
    const rest = cookies.filter(value => !value.startsWith(cookie + '=')).join('; ');
    if (rest) req.headers.cookie = rest;
    else delete req.headers.cookie;
    return ticket.slice(cookie.length + 1);
}

function validHost(req) {
    return req.headers.host === host && (req.headers['x-forwarded-proto'] ?? 'https') === 'https';
}

export function createPreview({ directory, frontend, api, onControl }) {
    const file = join(directory, 'devices.json');
    const devices = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    let code;
    let expires = 0;
    let pin;
    let attempts = 0;
    const pairing = createServer((req, res) => {
        const navigation =
            req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
        if (req.headers.host !== localHost || req.headers.origin || (!navigation && req.headers['sec-fetch-site'] === 'cross-site')) {
            return res.writeHead(403).end();
        }
        if (req.method === 'POST' && req.headers['x-fd-runtime'] && onControl) {
            return onControl(req, res);
        }
        if (req.method !== 'GET' || req.url !== '/') return res.writeHead(404).end();
        code = nonce();
        pin = String(randomInt(1_000_000)).padStart(6, '0');
        attempts = 5;
        expires = Date.now() + 600_000;
        const url = origin + '/__pair#' + code;
        const ru = !req.headers['accept-language']?.startsWith('en');
        const scan = ru
            ? 'Отсканируйте код камерой телефона и откройте ссылку в Chrome.'
            : 'Scan with your phone camera and open the link in Chrome.';
        const open = ru ? 'Открыть на этом компьютере' : 'Open on this computer';
        const hint = ru
            ? 'Код действует 10 минут. Обновите страницу, чтобы получить новый.'
            : 'Valid for 10 minutes. Refresh for a new code.';
        const label = ru ? 'Код для установленного приложения' : 'Code for the installed app';
        page(
            res,
            200,
            `<p>${scan}</p>${renderSVG(url, { border: 4 })}<p>${label}<br><strong>${pin}</strong></p><a href="${url}">${open}</a><p><small>${hint}</small></p>`,
        );
    });

    const proxy = createProxyServer();
    proxy.on('proxyRes', upstream => {
        upstream.headers['cache-control'] = 'private, no-store';
        delete upstream.headers['access-control-allow-origin'];
    });
    function route(req) {
        const backend = /^\/(?:api\/v1|hubs)\//.test(req.url);
        for (const key of Object.keys(req.headers)) {
            if (key.startsWith('x-forwarded-') || key === 'forwarded') delete req.headers[key];
        }
        if (backend) req.headers['x-forwarded-proto'] = 'https';
        return { target: backend ? api : frontend, changeOrigin: !backend };
    }

    const gateway = createServer((req, res) => {
        res.setHeader('Cache-Control', 'private, no-store');
        if (!validHost(req)) return res.writeHead(403).end();
        const path = req.url.split('?')[0];
        if (installFiles.has(path) && ['GET', 'HEAD'].includes(req.method)) {
            const type = path.endsWith('.png') ? 'image/png' : path.endsWith('.svg') ? 'image/svg+xml' : 'application/manifest+json';
            return res.writeHead(200, { 'Content-Type': type }).end(installFiles.get(path));
        }
        const ru = !req.headers['accept-language']?.startsWith('en');
        const retry = ru
            ? 'Откройте на компьютере http://127.0.0.1:4217 и отсканируйте новый QR-код.'
            : 'Open http://127.0.0.1:4217 on the computer and scan a new QR code.';
        if (path === '/__pair' && req.method === 'GET') {
            // A URL fragment stays out of HTTP access logs. Redeem it exactly once.
            return page(
                res,
                200,
                `<p hidden>${retry}</p>`,
                `
                const code = location.hash.slice(1);
                history.replaceState(null, '', '/__pair');
                fetch('/__pair', {method:'POST', headers:{'x-pair-code':code}})
                    .then(response => {
                        if (response.status === 204) location.replace('/');
                        else document.querySelector('p').hidden = false;
                    }).catch(() => document.querySelector('p').hidden = false);
            `,
            );
        }
        if (path === '/__pair/resume' && req.method === 'POST') {
            const ticket = paired(req, devices);
            if (req.headers.origin !== origin || !ticket) return res.writeHead(403).end();
            return accept(res, ticket, Math.ceil((devices[digest(ticket)] - Date.now()) / 1000));
        }
        if (path === '/__pair' && req.method === 'POST') {
            if (!code || req.headers.origin !== origin || Date.now() >= expires) {
                return res.writeHead(403).end();
            }
            const input = req.headers['x-pair-code'];
            if (input !== code) {
                if (attempts === 0 || !/^\d{6}$/.test(input)) return res.writeHead(403).end();
                attempts--;
                if (input !== pin) return res.writeHead(403).end();
            }
            code = undefined;
            pin = undefined;
            const ticket = nonce();
            for (const key of Object.keys(devices)) if (devices[key] <= Date.now()) delete devices[key];
            devices[digest(ticket)] = Date.now() + lifetime * 1000;
            writeFileSync(file, JSON.stringify(devices), { mode: 0o600 });
            return accept(res, ticket, lifetime);
        }
        if (!paired(req, devices)) {
            if (req.method === 'GET' && req.headers.accept?.includes('text/html')) return launchPage(res, ru, path === '/');
            return res.writeHead(403).end();
        }
        proxy.web(req, res, route(req)).catch(() => {
            if (res.headersSent) res.destroy();
            else res.writeHead(502).end();
        });
    });
    gateway.on('upgrade', (req, socket, head) => {
        if (!validHost(req) || req.headers.origin !== origin || !paired(req, devices)) {
            return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        }
        proxy.ws(req, socket, route(req), head).catch(() => socket.destroy());
    });
    return { gateway, pairing };
}
