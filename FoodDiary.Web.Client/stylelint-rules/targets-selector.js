// Skip media wrappers and follow SCSS nesting without matching a separate child element.
export function targetsSelector(declaration, pattern) {
    for (let parent = declaration.parent; parent; parent = parent.parent) {
        if (parent.type !== 'rule') {
            continue;
        }
        const targets = parent.selectors.map(selector => selector.split(/[\s>+~]/).at(-1));
        if (targets.some(target => pattern.test(target))) {
            return true;
        }
        if (!targets.some(target => target.startsWith('&'))) {
            return false;
        }
    }
    return false;
}
