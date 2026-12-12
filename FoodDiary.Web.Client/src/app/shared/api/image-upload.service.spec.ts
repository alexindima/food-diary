import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../environments/environment';
import { SKIP_AUTH } from '../../constants/http-context.tokens';
import { entityId } from '../models/semantics/entity-id';
import { signedImageUploadUrl } from '../models/semantics/image-location';
import { ImageUploadService } from './image-upload.service';

const baseUrl = environment.apiUrls.images;

function setup(): { service: ImageUploadService; httpMock: HttpTestingController } {
    TestBed.configureTestingModule({
        providers: [ImageUploadService, provideHttpClient(), provideHttpClientTesting()],
    });
    return { service: TestBed.inject(ImageUploadService), httpMock: TestBed.inject(HttpTestingController) };
}

describe('ImageUploadService', () => {
    let service: ImageUploadService;
    let httpMock: HttpTestingController;

    beforeEach(() => {
        ({ service, httpMock } = setup());
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('should request upload URL with file info', async () => {
        const file = new File(['image-data'], 'photo.jpg', { type: 'image/jpeg' });

        const mockResponse = {
            uploadUrl: 'https://s3.example.com/upload?signed=abc',
            fileUrl: 'https://cdn.example.com/photo.jpg',
            expiresAtUtc: '2026-03-28T12:00:00Z',
            assetId: 'asset-001',
        };

        const pending = firstValueFrom(service.requestUploadUrl(file));

        const req = httpMock.expectOne(`${baseUrl}/upload-url`);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({
            fileName: 'photo.jpg',
            contentType: 'image/jpeg',
            fileSizeBytes: file.size,
        });
        req.flush(mockResponse);
        const response = await pending;
        expect(response.uploadUrl).toBe('https://s3.example.com/upload?signed=abc');
        expect(response.assetId).toBe('asset-001');
    });

    it('uploads the selected file to the presigned URL with its content type and no app authentication', () => {
        const file = new File(['image-data'], 'photo.png', { type: 'image/png' });
        const presignedUrl = 'https://s3.example.com/upload?signed=xyz';

        service.uploadToPresignedUrl(signedImageUploadUrl(presignedUrl), file).subscribe();

        const req = httpMock.expectOne(presignedUrl);
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toBe(file);
        expect(req.request.headers.get('Content-Type')).toBe('image/png');
        expect(req.request.context.get(SKIP_AUTH)).toBe(true);
        req.flush('', { status: 200, statusText: 'OK' });
    });

    it('should confirm an uploaded asset before use', async () => {
        const assetId = 'asset-to-confirm';

        const pending = firstValueFrom(service.confirmUpload(entityId<'image-asset'>(assetId)));

        const req = httpMock.expectOne(`${baseUrl}/${assetId}/confirm`);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toBeNull();
        req.flush({ assetId, fileUrl: 'https://cdn.example.com/photo.jpg' });
        await expect(pending).resolves.toEqual({ assetId, fileUrl: 'https://cdn.example.com/photo.jpg' });
    });

    it('should delete asset', () => {
        const assetId = 'asset-to-delete';

        service.deleteAsset(entityId<'image-asset'>(assetId)).subscribe();

        const req = httpMock.expectOne(`${baseUrl}/${assetId}`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });
});

describe('Recipe photo upload transport', () => {
    let service: ImageUploadService;
    let httpMock: HttpTestingController;

    beforeEach(() => {
        ({ service, httpMock } = setup());
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('opts just this upload into protected recipe storage', () => {
        const file = new File(['image-data'], 'recipe.webp', { type: 'image/webp' });
        service.requestUploadUrl(file, true).subscribe();

        const req = httpMock.expectOne(`${baseUrl}/upload-url`);
        expect(req.request.body).toEqual({
            fileName: file.name,
            contentType: file.type,
            fileSizeBytes: file.size,
            keepPrivate: true,
        });
        req.flush({
            uploadUrl: 'https://s3.example.com/upload?signed=abc',
            fileUrl: 'https://cdn.example.com/recipe.webp',
            expiresAtUtc: '2026-03-28T12:00:00Z',
            assetId: 'photo',
        });
    });

    it('retrieves authorized owner preview data through the application API', async () => {
        const dataUrl = 'data:image/webp;base64,UklGRg==';
        const pending = firstValueFrom(service.getOwnerPreview(entityId<'image-asset'>('photo')));

        const req = httpMock.expectOne(`${baseUrl}/photo/content`);
        expect(req.request.method).toBe('GET');
        expect(req.request.context.get(SKIP_AUTH)).toBe(false);
        req.flush({ dataUrl });
        await expect(pending).resolves.toBe(dataUrl);
    });
});
