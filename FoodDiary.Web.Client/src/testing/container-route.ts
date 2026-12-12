import { Component, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

@Component({ selector: 'fd-test-child-page', templateUrl: './container-route.html' })
class ChildPageComponent {}

export async function renderChildRouteAsync(parent: Type<unknown>, path: string): Promise<HTMLElement | null> {
    TestBed.configureTestingModule({
        providers: [provideRouter([{ path, component: parent, children: [{ path: 'child', component: ChildPageComponent }] }])],
    });

    const harness = await RouterTestingHarness.create(`/${path}/child`);
    return harness.routeNativeElement;
}
