const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const sass = require("sass");

const SOURCE = path.resolve(__dirname, "../../src/core/project/grid-foundation/assets/styles");

function compileWithMap(context, map) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-grid-foundation-"));
    context.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.cpSync(SOURCE, root, { recursive: true });
    fs.writeFileSync(path.join(root, "_variables.scss"), `$grid: ${map};\n`);
    return sass.compile(path.join(root, "base.scss"), { style: "expanded" }).css;
}

const baseMap = (columns, breakpoints = "()") => `(
    columns: ${columns},
    max-width: 1200px,
    gutter-x: 24px,
    gutter-y: 1rem,
    padding-x: 0,
    breakpoints: ${breakpoints}
)`;

test("grid foundation generates only configured spans and starts for multiple column counts", (context) => {
    for (const columns of [12, 16, 20]) {
        const css = compileWithMap(context, baseMap(columns));
        assert.match(css, new RegExp(`\\.col-${columns}\\s*\\{`));
        assert.match(css, new RegExp(`\\.start-${columns}\\s*\\{`));
        assert.doesNotMatch(css, new RegExp(`\\.col-${columns + 1}\\s*\\{`));
        assert.match(css, /\.container\s*\{/);
        assert.match(css, /\.grid\s*\{/);
        assert.match(css, /\.subgrid\s*\{/);
    }
});

test("grid foundation supports no breakpoints and arbitrary mobile-first breakpoint names", (context) => {
    const withoutBreakpoints = compileWithMap(context, baseMap(12));
    assert.doesNotMatch(withoutBreakpoints, /@media/);

    const oneBreakpoint = compileWithMap(context, baseMap(12, "(compact: (min-width: 40em))"));
    assert.match(oneBreakpoint, /\.compact-12\s*\{/);
    assert.match(oneBreakpoint, /@media \(min-width: 40em\)/);

    const breakpoints = `(
        tablet-wide: (min-width: 40rem, gutter-x: 2rem),
        custom-2: (min-width: 64rem, max-width: 80rem, gutter-y: 1.5rem)
    )`;
    const css = compileWithMap(context, baseMap(16, breakpoints));
    assert.match(css, /\.tablet-wide-16\s*\{/);
    assert.match(css, /\.tablet-wide-start-16\s*\{/);
    assert.match(css, /\.tablet-wide-full\s*\{/);
    assert.match(css, /\.custom-2-16\s*\{/);
    assert.match(css, /@media \(min-width: 40rem\)/);
    assert.match(css, /@media \(min-width: 64rem\)/);
    assert.match(css, /grid-template-columns: repeat\(16, minmax\(0, 1fr\)\)/);
});

test("grid foundation accepts unitless zero for both gutters and container padding", (context) => {
    const map = baseMap(12)
        .replace("gutter-x: 24px", "gutter-x: 0")
        .replace("gutter-y: 1rem", "gutter-y: 0");
    const css = compileWithMap(context, map);
    assert.match(css, /row-gap: 0;/);
    assert.match(css, /column-gap: 0;/);
    assert.match(css, /padding-inline: 0;/);
});

test("grid foundation emits deterministic independent span and start rules with full resets", (context) => {
    const css = compileWithMap(context, baseMap(12, "(wide: (min-width: 60em))"));
    const span = css.indexOf(".col-6 {");
    const start = css.indexOf(".start-4 {");
    const startAuto = css.indexOf(".start-auto {");
    const full = css.indexOf(".full {");
    assert.ok(span >= 0 && start > span && startAuto > start && full > startAuto);
    assert.match(css, /\.col-6\s*\{\s*--shorty-grid-span-start:\s*auto;\s*grid-column-end: span 6;/);
    assert.match(css, /\.start-4\s*\{\s*--shorty-grid-start:\s*4;/);
    assert.match(css, /\.start-auto\s*\{\s*--shorty-grid-start:\s*initial;/);
    for (const selector of [".full", ".wide-full"]) {
        const rule = css.slice(css.indexOf(selector + " {")).split("}", 1)[0];
        assert.match(rule, /--shorty-grid-start:\s*initial;\s*--shorty-grid-span-start:\s*initial;\s*grid-column-end: -1;/);
    }
    assert.match(css, /\.wide-start-auto\s*\{\s*--shorty-grid-start:\s*initial;/);
    assert.match(css, /\.grid > \*,\s*\.subgrid > \*\s*\{[\s\S]*?grid-column-start: var\(--shorty-grid-start, var\(--shorty-grid-span-start, 1\)\);\s*grid-column-end: -1;/);
});

test("grid foundation validates units, values, breakpoint order, units and supported keys", (context) => {
    const invalidMaps = [
        [baseMap(0), /columns must be a positive integer/],
        [baseMap(12).replace("max-width: 1200px", "max-width: 1200vw"), /unsupported unit 'vw'/],
        [baseMap(12).replace("gutter-x: 24px", "gutter-x: -1px"), /must not be negative/],
        [baseMap(12, "(one: (min-width: 768px), two: (min-width: 48rem))"), /same unit/],
        [baseMap(12, "(later: (min-width: 1000px), earlier: (min-width: 900px))"), /unique and ascending/],
        [baseMap(12, "(bad_name: (min-width: 40rem))"), /breakpoint name/],
        [baseMap(12, "(wide: (min-width: 40rem, columns: 16))"), /unsupported key 'columns'/],
        [baseMap(12).replace("padding-x: 0", "padding-x: 1"), /must use px, rem, or em/],
    ];
    for (const [map, expected] of invalidMaps) {
        assert.throws(() => compileWithMap(context, map), (error) => {
            assert.match(error.message, /Grid Foundation:/);
            assert.match(error.message, expected);
            return true;
        });
    }
});
