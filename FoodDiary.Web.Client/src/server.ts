import { join } from 'node:path';

import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import express, { type Request } from 'express';

import { recipeSitemapAsync } from './server/recipe-sitemap';
import { assertScriptCspReady, createSsrScriptPolicy } from './server/script-csp';

const browserDistFolder = join(import.meta.dirname, '../browser');
const DEFAULT_PORT = 4000;
const NOT_FOUND = 404;
const errorDocuments = new Set(['/404', '/ru/404', '/404/', '/ru/404/']);

const app = express();
const angularApp = new AngularNodeAppEngine();
const enforceScriptCsp = isMainModule(import.meta.url) || process.env['pm_id'] !== undefined;
const requestNonces = new WeakMap<Request, string>();

app.get('/health/ssr', (_req, res) => {
    if (enforceScriptCsp) {
        assertScriptCspReady();
    }
    res.type('text/plain').send('Healthy');
});

app.use(['/explore', '/ru/explore'], (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (enforceScriptCsp) {
        const { nonce, policy } = createSsrScriptPolicy();
        requestNonces.set(req, nonce);
        res.setHeader('Content-Security-Policy', policy);
    }
    next();
});

app.get(['/explore/sitemap.xml', /^\/explore\/sitemap-(\d+)\.xml$/u], async (req, res) => {
    const result = await recipeSitemapAsync(process.env['SSR_API_ORIGIN'] ?? 'http://localhost:5300', req.params['0']);
    if ('xml' in result) {
        res.type('application/xml').send(result.xml);
    } else {
        res.status(result.status).end();
    }
});

/**
 * Serve static files from /browser
 */
app.use(
    express.static(browserDistFolder, {
        maxAge: '1y',
        index: false,
        redirect: false,
    }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
    void angularApp
        .handle(req, { cspNonce: requestNonces.get(req) })
        .then(response => {
            if (response !== null) {
                // Angular serves prerendered documents with 200, including the two error templates.
                const result =
                    response.ok && errorDocuments.has(req.path)
                        ? new Response(response.body, { status: NOT_FOUND, headers: response.headers })
                        : response;
                void writeResponseToNodeResponse(result, res);
                return;
            }

            next();
        })
        .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id'] !== undefined) {
    const port = process.env['PORT'] ?? DEFAULT_PORT;
    app.listen(port, error => {
        if (error !== undefined) {
            throw error;
        }

        // eslint-disable-next-line no-console -- Server startup logs should go to stdout.
        console.log(`Node Express server listening on http://localhost:${port}`);
    });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
