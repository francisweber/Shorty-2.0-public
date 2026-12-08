# ADR-0008: Component instances and page-local content

- **Status:** Accepted
- **Date:** 2026-11-10

## Context

A reusable component type can appear more than once on the same page, with different editorial content each time. The component type identifier alone cannot identify an individual use of that component or its content.

Page composition must remain authored directly in templates. JSON provides content data and must not become a page-level manifest that controls component order. Large page-content files should also remain manageable.

## Decision

- Distinguish the **component type ID** from the **component instance ID**.
- The component type ID is derived from the component directory, e.g. \`gallery\`.
- Every use of a component type on a page has its own stable, meaningful instance ID, e.g. \`gallery-main\` or \`gallery-references\`.
- The instance ID is the basename of the JSON file containing that instance's editorial data.
- Instance data files live with the active page's data, under \`data/pages/<page>/components/\`; they do not live inside the reusable component implementation.
- The page template controls composition and invokes the component type with its instance ID, for example:

  \`\`\`twig
  {{ component('gallery', 'gallery-main') }}
  {{ component('gallery', 'gallery-references') }}
  \`\`\`

- The component helper resolves the registered component type, loads the matching page-local JSON file, validates it against the component type's data contract, and passes an explicit data context to the component template.
- Instance IDs are stable and meaningful. They are not randomly generated at render time.
- A component instance ID does not automatically become an HTML \`id\` attribute. Reusable CSS classes identify the component styling; an HTML ID is added only when required and must be unique in the rendered document.
- Component metadata uses a file named after the component directory/type ID, e.g. \`components/gallery/gallery.json\`.

## Consequences

- A component type can be reused multiple times on one page with independent content.
- The template makes the relationship between a component invocation and its content file explicit.
- Editorial content stays page-local and independent of the reusable component implementation.
- The same data contract can validate every instance of a component type.
- The complete page/global data loading lifecycle and exact page-template naming remain implementation details to define.

## Amendment — direct data and nested composition (2026-12-01)

The original two-string helper and page-local file identity remain supported
unchanged. In addition, `component(type, dataMap, localKey)` renders directly
provided instance data against the registered type's existing `dataSchema`.
No additional metadata fields, schemas or data-provider format are required.

Type and file-instance IDs may be dynamic expressions, validated at runtime;
arbitrary template paths are never accepted. Direct local keys are nonempty
strings, unique per parent render invocation across component types. Reused
file-backed parents obtain separate occurrence scopes for their children.
Identities are internal and never automatically become HTML IDs. Repeated direct
items need distinct stable local keys. See the component-system document for the
precise API and key rules.

All real component calls share validation, rendering and SCSS/JS/asset collection.
Twig includes remain unregistered partial/template reuse. Existing active-file
cycle detection and the Twig depth limit remain in force. Definition validation
is separate from build-time validation of the actually rendered instance data.

This extends the original file-only data-source decision; page composition
remains in Twig, and editorial child arrays may live in the parent instance data.
Starter Kits and Figma tooling remain independent clients of this Core contract.
