export function isProductBarcode(code: string): boolean {
    return /^(?:\d{8}|\d{12,14})$/.test(code);
}
