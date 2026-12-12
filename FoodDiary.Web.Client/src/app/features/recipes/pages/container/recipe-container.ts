import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
    selector: 'fd-recipe-container',
    imports: [RouterOutlet],
    templateUrl: './recipe-container.html',
    styleUrl: './recipe-container.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeContainerComponent {}
