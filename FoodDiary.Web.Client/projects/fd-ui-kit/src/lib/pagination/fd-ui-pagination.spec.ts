import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiPaginationComponent } from './fd-ui-pagination';

const SHORT_TOTAL_ITEMS = 50;
const LONG_TOTAL_ITEMS = 100;
const PAGE_SIZE = 10;
const PAGE_INDEX = 3;
const EXPECTED_BUTTON_COUNT = 7;
const ACTIVE_PAGE_LABEL = '4';

describe('FdUiPaginationComponent', () => {
    let fixture: ComponentFixture<FdUiPaginationComponent>;
    let component: FdUiPaginationComponent;

    const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const pageButtons = (): HTMLButtonElement[] => Array.from(host().querySelectorAll<HTMLButtonElement>('.fd-ui-pagination__button'));

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiPaginationComponent],
            providers: [provideTranslateTesting()],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiPaginationComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should render page buttons from length and pageSize', () => {
        fixture.componentRef.setInput('length', SHORT_TOTAL_ITEMS);
        fixture.componentRef.setInput('pageSize', PAGE_SIZE);
        fixture.detectChanges();

        expect(pageButtons()).toHaveLength(EXPECTED_BUTTON_COUNT);
    });

    it('should render translated navigation labels', () => {
        fixture.componentRef.setInput('length', SHORT_TOTAL_ITEMS);
        fixture.componentRef.setInput('pageSize', PAGE_SIZE);
        fixture.detectChanges();

        const nav = host().querySelector<HTMLElement>('.fd-ui-pagination');
        const buttons = pageButtons();

        expect(nav?.getAttribute('aria-label')).toBe('PAGINATION.LABEL');
        expect(requiredItem(buttons, 0).textContent.trim()).toBe('PAGINATION.PREVIOUS');
        expect(buttons.at(-1)?.textContent.trim()).toBe('PAGINATION.NEXT');
    });

    it('should set active page from pageIndex', () => {
        fixture.componentRef.setInput('length', LONG_TOTAL_ITEMS);
        fixture.componentRef.setInput('pageSize', PAGE_SIZE);
        fixture.componentRef.setInput('pageIndex', PAGE_INDEX);
        fixture.detectChanges();

        const activeButton = host().querySelector<HTMLButtonElement>('.fd-ui-pagination__button--active');
        expect(activeButton?.textContent.trim()).toBe(ACTIVE_PAGE_LABEL);
    });

    it('should update pageIndex when page clicked', () => {
        fixture.componentRef.setInput('length', LONG_TOTAL_ITEMS);
        fixture.componentRef.setInput('pageSize', PAGE_SIZE);
        fixture.detectChanges();

        const buttons = pageButtons();
        requiredItem(buttons, 2).click();

        expect(component['pageIndex']()).toBe(1);
    });

    it('does not request another page when the current page is clicked', () => {
        fixture.componentRef.setInput('length', LONG_TOTAL_ITEMS);
        fixture.componentRef.setInput('pageIndex', PAGE_INDEX);
        fixture.detectChanges();
        const pageChanged = vi.fn();
        component.pageIndex.subscribe(pageChanged);

        const activePage = host().querySelector<HTMLButtonElement>('button[aria-current="page"]');
        expect(activePage).not.toBeNull();
        activePage?.click();

        expect(component.pageIndex()).toBe(PAGE_INDEX);
        expect(pageChanged).not.toHaveBeenCalled();
    });
});
