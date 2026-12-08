# ADR-0018: Shared project layout foundation

- **Status:** Accepted
- **Date:** 2026-12-04
- **Related:** [ADR-0015](ADR-0015-figma-to-shorty-agent-independent-design-integration.md), [Starter-Kit installation and preview conventions](../08-starter-kit-installation.md)

## Context

Shorty projects need a consistent way to place page regions and components on a
project-owned responsive layout. The same foundation must work for manually
authored projects, optional Starter Kits, Figma imports and CMS-rendered pages.
It must not prescribe a visual system or fixed design values.

The Starter-Kit's current grid is an optional reference, not a Core-wide
contract. It centralizes a 12-column default, two breakpoints, one gap and
container width/padding. Its classes provide a container and grid with
responsive spans expressed through custom properties. It does not configure
every relevant layout parameter responsively or generate a general set of
placement classes. The Core Inspector can visualize an actual grid marked with
`data-guide-grid` by reading its computed tracks, gap and position; it does not
configure or generate the grid.

## Decision

- Every project uses one centrally configurable layout foundation for outer
  placement. CSS Grid is the standard for raster-based layouts; Flexbox is
  complementary. Projects must not maintain competing grid systems.
- The project defines its own column count, horizontal and vertical gaps, outer
  margins, maximum content width and breakpoints. Every relevant parameter can
  be configured responsively. Shorty prescribes no column count or spacing
  values.
- A consistent set of HTML layout classes represents responsive column spans
  and grid positions. SCSS generates these classes from the central project
  configuration. Regular placement does not use dynamically generated
  instance-specific CSS rules.
- Outer placement is separate from component presentation and internal layout.
  Layout-relevant nested components respect the shared raster geometry, and
  full-width regions can keep their content aligned to that raster.
- The Inspector visualizes the project's actual grid. The Figma importer
  configures this existing system rather than creating another one. Consistent
  Figma variable names may aid mapping but are not an import requirement.
- CMS output can select pre-generated layout classes at runtime without SCSS
  recompilation. Shorty pages can provide example CMS page compositions.
- A later change to the global column count does not require automatic
  conversion of existing placements.

These principles apply equally to manually developed projects, Starter-Kit
projects and Figma imports. They establish the Core contract, not an included
Starter-Kit grid or visual component library.

## Detailed foundation contract

The following details complete the project-facing contract without changing
the architecture above.

### Ownership and source files

The Core provides the shared Grid Foundation once as editable SCSS source in the
customer project. Starter Kits and Figma tooling provide project-specific design
values for that same foundation; they do not carry a second grid implementation.
There is no ongoing synchronization, automatic update, or overwrite.

New projects use this recommended structure:

```text
assets/styles/
├── base.scss
├── _variables.scss
├── _colors.scss
├── _typography.scss
├── _grid.scss
└── _reset.scss
```

`_variables.scss` contains the single project-owned `$grid` Sass map;
`_grid.scss` contains the shared class-generation logic; `base.scss` imports the
required partials. Sass generates the classes during the existing stylesheet
build. No parallel JSON configuration, JavaScript class generator, dependency,
or second source of grid values is introduced. This is a recommended layout for
new projects, not a forced migration of existing Sass files.

The map defines a positive integer `columns`, `max-width`, `gutter-x`,
`gutter-y`, `padding-x`, and zero or more named breakpoints. Breakpoint names
and minimum-width boundaries are project-defined and unique; boundaries are
ascending. The recommended naming convention is `xs`, `sm`, `md`, `lg`, and `xl`.
The scaffold defines `md` at 768 px and `lg` at 1200 px. Existing projects keep their names and values. A breakpoint may override `max-width`, `gutter-x`, `gutter-y`, and
`padding-x`; omitted values inherit. The column count remains constant across a
project's breakpoints. Example values are illustrative, not defaults required
by Shorty.

The initial Core implementation supports `px`, `rem`, and `em` lengths.
`gutter-x`, `gutter-y`, and `padding-x` also accept unitless `0`. Breakpoint
minimum widths must all use the same unit within a map. The initial
configuration does not accept CSS expressions such as `calc()` or `clamp()`;
unsupported values fail Sass compilation with an actionable error.

### Generated class contract

The foundation generates only classes supported by the configured column count
and breakpoint names:

- `container`, `grid`, and `subgrid` establish the three layout roles.
- `col-N` selects a local column span; `full` fills the local grid width.
- `start-N` selects a local start line; `start-auto` resets only the explicit
  start line.
- Responsive forms such as `lg-6`, `lg-full`, `lg-start-3`, and
  `lg-start-auto` apply at that breakpoint and above. Prior values remain active
  until overridden.

Span and start are independent except that `full` resets a previous explicit
start. A span without an explicit start uses normal grid auto-placement. Without an explicit span, an item fills its locally available grid width.
No span/offset aliases, margin/padding utilities, ordering, visibility,
alignment, vertical-position, overlay, or absolute-position utilities are part
of this contract. Regular placement does not generate per-instance CSS.

### Grid, container, and component behavior

Use CSS Grid with flexible `minmax(0, 1fr)` tracks, automatic content-height
rows, horizontal filling, and normal row auto-placement. Do not force vertical
stretching or create unintended implicit columns. Layout is mobile-first; CSS
contains the project's base rules followed by ascending breakpoint overrides.

`container` owns maximum content width, centering, and horizontal outer
padding. `grid` owns columns and horizontal/vertical gutters. `subgrid` adopts
the locally assigned parent columns and their horizontal gutters, with local
numbering starting at 1; rows remain independent and content-sized. Its
vertical row gap uses the same project's configured `gutter-y`, including its
responsive overrides. Nested subgrids may be nested further. `full` always
means the complete locally available grid width. `container` and `grid` may
share an element. A full-width
background with constrained content uses an ordinary project/component wrapper
around a container and grid; no extra container class is defined. Section
spacing belongs to the design system, not to grid gutters.

Outer placement controls a component's assigned width; components fill that
space by default and derive height from content. Components do not receive
grid parameters in their data contracts and do not need to know the project
column count. Their internal Grid, Flexbox, and presentation remain local.
CMS output selects the same pre-generated HTML classes and compiled CSS without
JavaScript layout calculations or runtime Sass compilation.

### Validation and Inspector boundary

The Sass build validates the map: positive integer column count; a positive
`max-width`; supported non-negative lengths for gutters and padding; unique,
valid breakpoint names; unique ascending minimum widths; and only supported
responsive overrides.
Invalid configuration fails the stylesheet build with an actionable message.
This validation is build-time Sass validation, not a new JSON Schema contract.

The Inspector retains `data-guide-grid` as its entry point. Its development
diagnostic reads the active Foundation `.grid` rule and computed CSSOM values;
it compares explicit tracks with the browser's resolved tracks, and derives
Subgrid-local line counts from computed Subgrid serialization. Current computed
start/span values are checked at the preview width. Errors receive a visible
marker and explanation; uncertain cases are reported separately. The diagnostic
does not correct classes or reconstruct the Sass map.

The diagnostic only follows Foundation `.grid` and `.subgrid` roles directly
nested inside the marked Foundation grid. A marked non-Foundation CSS grid
continues to support the existing visual overlay but is not diagnosed. A
component's independent internal grid is not traversed through its wrapper.
Preview layouts with intervening non-grid wrappers are outside the diagnostic scope. An empty inspection reports that no placements were checked.
Responsive inheritance and resets are evaluated by the browser at the current
viewport; the Inspector does not report every breakpoint at once.

The browser does not always expose enough information for a safe conclusion.
Unreadable cross-origin stylesheets, ambiguous or overridden grid definitions,
unsupported track serialization, transformed coordinate systems, and
auto-placement whose box does not map uniquely to local grid lines are marked
not uniquely checkable. A Subgrid exposes its local line count but not resolved
numeric inherited track sizes directly; geometry is derived from its parent
grid only when that mapping is unambiguous. These diagnostics do not replace
project build validation or broader CMS acceptance.

## Consequences

- New project layout values remain project decisions; no universal grid values
  or mandatory design tokens are introduced.
- Component styles continue to control internal presentation. Their outer
  placement uses the shared generated classes where raster placement applies.
- The Inspector's existing `data-guide-grid` overlay remains a visualization of
  a real project grid and does not create or configure one.
- A Figma importer maps source design values into the project's existing
  configuration. Variable naming conventions are optional mapping assistance.
- A CMS may emit the generated classes directly and does not need a build-time
  stylesheet compilation for content placement.

## Open implementation details

The project map, class names, responsive semantics, container responsibilities,
CSS Grid/Subgrid behavior, and CMS class contract are implemented in Core. The
Core provides the SCSS source, which `shorty init` and `shorty install foundation`
share. Existing projects receive a conflict-safe, one-time installation: missing
files are added, identical files skipped, all conflicts reported before writing,
and existing files are never overwritten. There is no automatic migration or
synchronization. Responsive Inspector diagnostics for Foundation grids and
nested subgrids are implemented in the development component page and covered
by host browser tests. Broader CMS acceptance remains future validation;
generated classes are available for CMS output without JavaScript layout
calculations or runtime Sass compilation.

Implement the shared mechanism in Core without a framework, extra dependency,
or coupling to the Starter Kit or Figma importer. The importer's ability to
declare and preserve Sass partial resources is a separate open integration task
in that repository.
