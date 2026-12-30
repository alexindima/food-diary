export function productSearchSeed(query: string | null | undefined): { initialName?: string; initialBarcode?: string } {
    const text = query?.trim();
    if (text === undefined || text.length === 0) {
        return {};
    }
    return /^\d{8,14}$/.test(text) ? { initialBarcode: text } : { initialName: text };
}
