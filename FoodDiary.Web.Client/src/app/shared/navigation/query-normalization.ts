import { containsTree, type Navigation } from '@angular/router';

/** Marks a replace-only URL correction that reflects the already active page. */
export const NORMALIZE_ROUTE_QUERY = Symbol('normalize route query');

export function isRouteQueryNormalization(navigation: Navigation | null): boolean {
    const previous = navigation?.previousNavigation?.finalUrl;
    return (
        previous !== undefined &&
        navigation?.extras.info === NORMALIZE_ROUTE_QUERY &&
        navigation.extras.replaceUrl === true &&
        containsTree(previous, navigation.initialUrl, { paths: 'exact', matrixParams: 'exact', queryParams: 'ignored' })
    );
}
