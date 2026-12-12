import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
    selector: 'fd-page-body',
    templateUrl: './page-body.html',
    styleUrl: './page-body.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageBodyComponent {}
