import { restrictImports } from './imports.mjs';

export const angularImports = {
    ...restrictImports('angular-standalone', [
        'error',
        {
            paths: [
                {
                    name: '@angular/common',
                    importNames: ['CommonModule'],
                    message: 'Import the standalone directives and pipes used by the template instead of CommonModule.',
                },
                {
                    name: '@angular/platform-browser-dynamic',
                    message: 'Use bootstrapApplication() or platformBrowser() from @angular/platform-browser.',
                },
            ],
            patterns: [
                {
                    group: ['@angular/platform-browser-dynamic/*'],
                    message: 'Use the corresponding standalone browser APIs from @angular/platform-browser.',
                },
            ],
        },
    ]),
    ...restrictImports('angular-lifecycle', [
        'error',
        {
            paths: [
                {
                    name: '@angular/core',
                    importNames: ['OnInit'],
                    message: 'Use constructor initialization, effect(), or computed() instead of OnInit.',
                },
                {
                    name: '@angular/core',
                    importNames: ['AfterViewInit'],
                    message: 'Use viewChild() with effect() and afterNextRender() instead of AfterViewInit.',
                },
                {
                    name: '@angular/core',
                    importNames: ['AfterViewChecked'],
                    message: 'Avoid AfterViewChecked. Use signal queries, effect(), or afterNextRender() instead.',
                },
                {
                    name: '@angular/core',
                    importNames: ['AfterContentInit'],
                    message: 'Avoid AfterContentInit. Use contentChild()/contentChildren() with effect() instead.',
                },
                {
                    name: '@angular/core',
                    importNames: ['AfterContentChecked'],
                    message: 'Avoid AfterContentChecked. Use signal queries and computed() instead.',
                },
                {
                    name: '@angular/core',
                    importNames: ['DoCheck'],
                    message: 'Avoid DoCheck. Use signals, computed(), and explicit reactive state instead.',
                },
                {
                    name: '@angular/core',
                    importNames: ['HostListener'],
                    message: 'Use the host metadata property or fromEvent() instead of HostListener.',
                },
                {
                    name: '@angular/core',
                    importNames: ['HostBinding'],
                    message: 'Use the host metadata property instead of HostBinding.',
                },
            ],
        },
    ]),
};
