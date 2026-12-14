// The routed page extends ProductListBaseComponent and deliberately shares its layout.
// Template lint must check this file against the page, not the adjacent abstract directive.
export const sharedComponentTemplates = new Map([
    ['src/app/features/products/pages/list/product-list-page.ts', '../../components/list/product-list-base/product-list-base.html'],
]);
