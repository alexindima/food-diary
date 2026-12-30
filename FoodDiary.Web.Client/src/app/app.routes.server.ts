import { RenderMode, type ServerRoute } from '@angular/ssr';

import { routes, STATIC_NOT_FOUND_PATHS } from './app.routes';
import { localizedPublicPath, PUBLIC_MARKETING_PATHS } from './config/public-site-paths';

const marketingPaths = Array.from(PUBLIC_MARKETING_PATHS).flatMap(path =>
    (['en', 'ru'] as const).map(locale => localizedPublicPath(path, locale).slice(1)),
);
const staticPaths = [...marketingPaths, ...STATIC_NOT_FOUND_PATHS];
const catalogs = ['explore', 'ru/explore'];
const publicPaths = new Set([...staticPaths, ...catalogs, '**']);

// Keep authentication, private routes and their lazy children out of the public error fallback.
const clientRoutes = routes.flatMap(({ path, loadChildren }): ServerRoute[] => {
    if (path === undefined || publicPaths.has(path)) {
        return [];
    }
    return [{ path: loadChildren === undefined ? path : `${path}/**`, renderMode: RenderMode.Client }];
});

export const serverRoutes: ServerRoute[] = [
    ...staticPaths.map((path): ServerRoute => ({ path, renderMode: RenderMode.Prerender })),
    ...clientRoutes,
    ...catalogs.map((path): ServerRoute => ({ path: `${path}/**`, renderMode: RenderMode.Server })),
    { path: '**', renderMode: RenderMode.Server },
];
