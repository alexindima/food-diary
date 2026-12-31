import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ExploreInteractionsFacade } from '../../lib/explore-interactions.facade';
import type { ContentReport, CreateReportDto } from '../../models/report.data';
import { ReportDialogComponent, type ReportDialogData } from './report-dialog';
import { REPORT_REASON_MAX_LENGTH } from './report-dialog.tokens';

const REPORT_REASON_TEST_MAX_LENGTH = 12;

const dialogData: ReportDialogData = {
    target: { kind: 'recipe', recipeId: entityId<'recipe'>('recipe-1') },
};

let fixture: ComponentFixture<ReportDialogComponent>;
let component: ReportDialogComponent;
let reportService: ExploreInteractionsFacadeMock;
let dialogRef: { close: ReturnType<typeof vi.fn> };
let toastService: { success: ReturnType<typeof vi.fn> };

beforeEach(() => {
    reportService = {
        createReport: vi.fn((dto: CreateReportDto) => of(createReport(dto))),
    };
    dialogRef = { close: vi.fn() };
    toastService = { success: vi.fn() };

    TestBed.configureTestingModule({
        imports: [ReportDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: ExploreInteractionsFacade, useValue: reportService },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: dialogData },
            { provide: FdUiToastService, useValue: toastService },
            { provide: REPORT_REASON_MAX_LENGTH, useValue: REPORT_REASON_TEST_MAX_LENGTH },
        ],
    });

    fixture = TestBed.createComponent(ReportDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
});

describe('ReportDialogComponent', () => {
    it('submits a trimmed reason from the fixed footer outside the scrolling field', () => {
        const host = fixture.nativeElement as HTMLElement;
        const reason = requiredItem(host.querySelectorAll<HTMLTextAreaElement>('.fd-ui-dialog__body textarea'), 0);
        expect(reason.labels[0]?.textContent).toContain('REPORT.REASON_LABEL');
        reason.value = '  Spam  ';
        reason.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        const actions = host.querySelectorAll<HTMLButtonElement>('.fd-ui-dialog__footer button');
        expect(actions).toHaveLength(2);
        requiredItem(actions, 1).click();

        expect(reportService.createReport).toHaveBeenCalledWith({
            target: { kind: 'recipe', recipeId: entityId<'recipe'>('recipe-1') },
            reason: 'Spam',
        });
        expect(toastService.success).toHaveBeenCalledWith('REPORT.SUCCESS');
        expect(dialogRef.close).toHaveBeenCalledWith(true);
    });

    it('does not submit blank reason', () => {
        component['form'].reason().value.set('   ');

        component['onSubmit']();

        expect(reportService.createReport).not.toHaveBeenCalled();
    });

    it('blocks duplicate reports and keeps the reason for retry after a failed request', () => {
        const pending = new Subject<ContentReport>();
        const dto = { target: dialogData.target, reason: 'Spam' };
        reportService.createReport.mockReturnValueOnce(pending);
        component['form'].reason().value.set(dto.reason);

        component['onSubmit']();
        component['onSubmit']();
        expect(reportService.createReport).toHaveBeenCalledExactlyOnceWith(dto);
        expect(component['isSubmitting']()).toBe(true);

        pending.error(new Error('failed'));
        expect(component['isSubmitting']()).toBe(false);
        expect(component['form'].reason().value()).toBe(dto.reason);
        expect(toastService.success).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();

        component['onSubmit']();
        expect(reportService.createReport).toHaveBeenCalledTimes(2);
        expect(reportService.createReport).toHaveBeenLastCalledWith(dto);
        expect(toastService.success).toHaveBeenCalledExactlyOnceWith('REPORT.SUCCESS');
        expect(dialogRef.close).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('stops listening for a pending report when the dialog is destroyed', () => {
        const pending = new Subject<ContentReport>();
        const dto = { target: dialogData.target, reason: 'Spam' };
        reportService.createReport.mockReturnValueOnce(pending);
        component['form'].reason().value.set(dto.reason);
        component['onSubmit']();
        expect(reportService.createReport).toHaveBeenCalledExactlyOnceWith(dto);
        expect(pending.observed).toBe(true);

        fixture.destroy();
        expect(pending.observed).toBe(false);
        pending.next(createReport(dto));
        pending.complete();
        expect(toastService.success).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('closes with false on cancel', () => {
        const host = fixture.nativeElement as HTMLElement;
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.fd-ui-dialog__footer button'), 0).click();

        expect(dialogRef.close).toHaveBeenCalledWith(false);
        expect(reportService.createReport).not.toHaveBeenCalled();
    });

    it('uses injected reason max length validator', () => {
        component['form'].reason().value.set('Too long reason');

        component['onSubmit']();

        expect(
            component['form']
                .reason()
                .errors()
                .some(error => error.kind === 'maxLength'),
        ).toBe(true);
        expect(reportService.createReport).not.toHaveBeenCalled();
    });
});

type ExploreInteractionsFacadeMock = {
    createReport: ReturnType<typeof vi.fn>;
};

function createReport(dto: CreateReportDto): ContentReport {
    return {
        id: entityId<'content-report'>('report-1'),
        reporterId: entityId<'user'>('user-1'),
        target: dto.target,
        reason: dto.reason,
        status: 'Pending',
        adminNote: null,
        createdAtUtc: utcInstant('2026-05-16T10:00:00.000Z'),
        reviewedAtUtc: null,
    };
}
