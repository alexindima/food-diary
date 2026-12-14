import { createClientId } from '../../../shared/lib/client-id.utils';

const BYTES_PER_KB = 1024;
const MIN_DIMENSION = 1;
const RESIZABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export type ImageResizeDimensions = {
    width: number;
    height: number;
};

export function createImageUploadId(prefix: string): string {
    return createClientId(prefix);
}

export function getMaxImageUploadBytes(maxSizeMb: number): number {
    return maxSizeMb * BYTES_PER_KB * BYTES_PER_KB;
}

export function canResizeImageType(type: string): boolean {
    return RESIZABLE_IMAGE_TYPES.has(type);
}

export function calculateImageResizeDimensions(width: number, height: number, maxDimension: number): ImageResizeDimensions | null {
    if (maxDimension <= 0) {
        return null;
    }

    const largestSide = Math.max(width, height);
    if (largestSide <= maxDimension) {
        return null;
    }

    const scale = maxDimension / largestSide;
    return {
        width: Math.max(MIN_DIMENSION, Math.round(width * scale)),
        height: Math.max(MIN_DIMENSION, Math.round(height * scale)),
    };
}

export async function resizeUploadImageAsync(
    file: File,
    options: { ownerDocument: Document; maxDimension: number | null; quality: number },
): Promise<File> {
    const { ownerDocument, maxDimension, quality } = options;
    if (maxDimension === null || maxDimension <= 0 || !canResizeImageType(file.type)) {
        return file;
    }

    const image = await loadImageAsync(file);
    const dimensions = calculateImageResizeDimensions(image.naturalWidth, image.naturalHeight, maxDimension);
    if (dimensions === null) {
        return file;
    }

    const canvas = ownerDocument.createElement('canvas');
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
        return file;
    }

    if (file.type === 'image/jpeg') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, dimensions.width, dimensions.height);
    }

    ctx.drawImage(image, 0, 0, dimensions.width, dimensions.height);
    const blob = await canvasToBlobAsync(canvas, file.type, quality);
    return new File([blob], file.name, { type: file.type, lastModified: file.lastModified });
}

async function loadImageAsync(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = (): void => {
            URL.revokeObjectURL(url);
            resolve(image);
        };
        image.onerror = (): void => {
            URL.revokeObjectURL(url);
            reject(new Error('Image load failed'));
        };
        image.src = url;
    });
}

async function canvasToBlobAsync(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            blob => {
                if (blob !== null) {
                    resolve(blob);
                } else {
                    reject(new Error('Canvas export failed'));
                }
            },
            type,
            quality,
        );
    });
}
