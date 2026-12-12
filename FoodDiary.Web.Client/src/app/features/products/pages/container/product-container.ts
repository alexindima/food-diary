import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
    selector: 'fd-product-container',
    imports: [RouterOutlet],
    templateUrl: './product-container.html',
    styleUrl: './product-container.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductContainerComponent {}
