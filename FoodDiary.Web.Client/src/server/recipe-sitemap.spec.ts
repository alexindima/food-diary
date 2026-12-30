// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { recipeSitemapAsync } from './recipe-sitemap';

const origin = 'http://api.test';
const OK = 200;
const id = 'd1d47b77-8821-4300-9d0f-6b82b2b8d2b6';
const payload = { page: 1, limit: 50, totalPages: 1, data: [{ id, name: 'Never include the title' }] };

describe('Public recipe sitemap', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('builds a paged index with one bounded anonymous lookup for the whole catalog', async () => {
        const request = vi.fn().mockResolvedValue(Response.json({ ...payload, totalPages: 2 }));
        vi.stubGlobal('fetch', request);
        const index = await recipeSitemapAsync(origin);
        expect(request).toHaveBeenCalledOnce();
        expect(request).toHaveBeenCalledWith(
            new URL('/api/v1/recipes/public?page=1&limit=50', origin),
            expect.objectContaining({ credentials: 'omit', cache: 'no-store', redirect: 'error' }),
        );
        expect(index.status).toBe(OK);
        expect('xml' in index && index.xml).toContain('https://fooddiary.club/explore/sitemap-2.xml');
    });

    it('publishes only validated IDs and drops hidden recipes on the next request', async () => {
        const request = vi
            .fn()
            .mockResolvedValueOnce(Response.json(payload))
            .mockResolvedValueOnce(Response.json({ ...payload, totalPages: 0, data: [] }));
        vi.stubGlobal('fetch', request);
        const first = await recipeSitemapAsync(origin, '1');
        expect(first.status).toBe(OK);
        expect('xml' in first && first.xml).toContain(`<loc>https://fooddiary.club/explore/${id}</loc>`);
        expect(JSON.stringify(first)).not.toContain('Never include');
        expect(await recipeSitemapAsync(origin, '1')).toEqual({ status: 404 });
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('rejects pages outside the API limit before making any HTTP request', async () => {
        const request = vi.fn();
        vi.stubGlobal('fetch', request);
        expect(await recipeSitemapAsync(origin, '10001')).toEqual({ status: 404 });
        expect(await recipeSitemapAsync(origin, '0')).toEqual({ status: 404 });
        expect(request).not.toHaveBeenCalled();
    });

    it('fails closed on invalid IDs, excessive totals and unavailable API responses', async () => {
        const request = vi
            .fn()
            .mockResolvedValueOnce(Response.json({ ...payload, data: [{ id: '<invalid>' }] }))
            .mockResolvedValueOnce(Response.json({ ...payload, totalPages: 10001 }))
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
            .mockRejectedValueOnce(new Error('timeout'));
        vi.stubGlobal('fetch', request);
        expect(await recipeSitemapAsync(origin, '1')).toEqual({ status: 503 });
        expect(await recipeSitemapAsync(origin)).toEqual({ status: 503 });
        expect(await recipeSitemapAsync(origin)).toEqual({ status: 503 });
        expect(await recipeSitemapAsync(origin)).toEqual({ status: 503 });
    });
});
