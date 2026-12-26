import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
    selector: 'fd-cycle-scene',
    templateUrl: './cycle-scene.html',
    styleUrl: './cycle-scene.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleSceneComponent {}
