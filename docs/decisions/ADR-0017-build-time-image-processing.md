# ADR-0017 – Build-time image derivatives

Status: **Accepted and implemented – Sharp approved by the project owner. Git snapshot; no new release tag.**

Date: 2026-12-02. The original decision proposal below is retained as history; the implementation and measured acceptance follow at the end.

## Verified baseline before implementation

- `src/core/site-builder.js::processProjectAssets()` compiles SCSS and copies other global assets unchanged. `writeAssets()` copies assets of registered components. Neither resizes or transcodes images.
- `renderPage()` delegates to `src/core/render/twig-worker.php`; its current helper is `component()`. Core has no standard Image component or responsive image data schema. Project components own their HTML/dataSchema, including alt text, dimensions, loading and crop presentation.
- `buildProject()` stages output transactionally before promotion. Its synchronous interface and rollback behaviour should remain intact.
- Runtime Node dependencies are AJV/Sass (`docker/runtime/package.json`); the standard Dockerfile has no image encoder. Development/production isolation already exists; image optimisation is not implemented merely because production output excludes Inspector assets.
- A separate customer project has its own JPEG slider cropper requiring PHP GD. It is not called by the Core build and must not become a second universal pipeline.

The reference project was tested at a fixed revision. The reported 146.4 MiB output is explained by original high-resolution rasters, not by Inspector resources. Lazy loading defers bytes; it does not reduce complete-page transfer.

## Approved decision

Add **Sharp as a pinned build dependency of the Docker runtime**, with platform-specific optional packages retained in the lockfile. No dependency on Figma Importer or Starter Kit, no encoder on the generated website and no host tool requirement. This material native dependency was explicitly approved before installation.

Sharp documents JPEG/PNG/WebP/AVIF support, transparency, no-enlargement resize, and prebuilt Linux musl ARM64/x64 binaries. The completed installation qualification is recorded below. Relevant primary documentation:

- https://sharp.pixelplumbing.com/install/
- https://sharp.pixelplumbing.com/api-resize/
- https://sharp.pixelplumbing.com/api-output/

Alternatives: PHP GD would also add native runtime dependencies and offer a narrower implementation. The locally installed `cwebp`/macOS `sips` tools are not standard Docker capabilities and must not become hidden host prerequisites. An external image CDN is unnecessary for this static build requirement.

## Small integration within the existing build

- Introduce an opt-in neutral Twig image utility returning source/srcset data, not a Core Image component and not arbitrary rewritten HTML. Existing components may adopt it without changing their public content schemas; the implemented API is specified below.
- Read source metadata once per build, expose the source catalogue to rendering, collect derivative requests during Twig rendering, and encode only requested variants in the existing staging transaction. Batch Node image work so there is no process per image. Keep the synchronous `buildProject()` API and atomic promotion; no new parallel project/build pipeline.
- Accept only regular local files in configured project asset roots or registered component asset directories; reject traversal, symlink escapes, malformed/oversized inputs and output collisions. No automatic external downloads.
- Keep source images immutable. Derivative identity includes source SHA-256, transform options and pinned encoder identity; identical bytes/settings share output. No timestamps or source absolute paths in names.
- Leave old project output unchanged unless optimisation is explicitly enabled/adopted. No global automatic HTML/CSS interpretation, viewport measurement or component-name inference.

## Proposed defaults and limits

- JPEG/PNG/WebP static rasters first; WebP quality 80, alpha quality 100; width candidates 320/640/960/1280/1920 px. Configurable project width list and quality, no enlargement, deduplicated capped widths. Treat these as proposed defaults to qualify visually, not a guarantee of correct quality for every image.
- Preserve aspect ratio. Do not recrop or double-apply Figma filters. Existing CSS crop/overlay and intrinsic layout remain component responsibilities; normalise orientation/colour handling explicitly and test it.
- SVG remains SVG. Animated inputs and unsupported formats are reported/preserved rather than silently flattened. AVIF deferred initially to avoid two encoder/quality regimes and longer builds before WebP is qualified.
- `srcset` describes actual encoded widths. **`sizes` belongs to the layout:** cropped elements may be wider than their visible frame. Core cannot reliably infer it from intrinsic dimensions. Missing sizes must be visible in diagnostics; any conservative fallback must be documented.
- Keep loading/alt/fetch priority under component control. No global lazy-loading of likely above-fold images.
- Derivatives alone do not shrink the folder if originals are also published. Preserve legacy copying by default. Allow an explicit source-only publication policy for managed images in an opted-in project; do not remove unknown/unmanaged assets through filename or usage heuristics. Mixed raw/helper references require diagnostics and retention or failure, not broken output. This policy must be explicit in the reference project test copy.
- Byte determinism is required within the same pinned runtime/encoder. Cross-platform or encoder-upgrade equivalence must not be promised without evidence.

## Isolated preliminary codec samples (not an implementation acceptance)

Existing host `cwebp 1.6.0`, quality 80, alpha quality 100, metadata removed, proportional resize; source files read-only, output only under `/tmp/shorty-image-decision-samples/`:

| reference project source | Original bytes | Sample output bytes | Target width | Encoding duration |
|---|---:|---:|---:|---:|
| `assets/images/figma-af00944828397ff28312a395602e8e2dc657fba29ed0a1a2e5eb4df16e25f045.jpg` | 11,053,428 | 81,774 | 1920 | 0.357 s |
| `assets/images/figma-02c8f5e267f7ec1284a13029b92bf79944fe6bc64606cf059fe15221660c3499.jpg` | 1,408,855 | 7,532 | 960 | 0.071 s |
| `assets/images/figma-0a679743e96961e74ab0d6863e7a9a0b9508e8d79950d638c5643e224f4a3a32.png` (alpha-channel source) | 8,344 | 884 | unchanged | 0.005 s |

Source SHA-256 values were checked before/after. These single runs show encoding potential only: not Sharp/Docker measurements, no approved visual quality comparison, no page-transfer/build-duration result, no proof of alpha pixel fidelity, and not a production pipeline. They must not be extrapolated to a claimed full-page reduction.

## Acceptance plan (results below)

1. Qualify locked dependency installation in the existing Docker runtime. Add targeted image, path, alpha, format, no-upscale, duplicate and failure/rollback tests; retain existing tests.
2. Clone only the committed reference project reference into an isolated test project. Adopt the utility in that copy, set explicit sizes for its layouts/crops and the publication policy. No changes to the reference, Core's unrelated local files, Kit or Importer.
3. Compare original/optimised production folder bytes, measured cold initial and full-scroll transfers, browser-selected desktop/mobile pixel widths, visual quality and cold/warm build times with the same environment. Preserve source hashes.
4. Check development/production builds, legacy output, deterministic repetitions and Docker tests. Update the existing architecture, rendering and project-configuration docs with implemented behaviour and measured results, not this proposal's assumptions.

The preceding plan describes the original decision gate. The approved implementation and completed evidence are recorded below. No staging, commit or push.


## Implemented result and reference project acceptance

Implementation: `src/core/images.js`, `src/core/render/twig-worker.php`, `src/core/site-builder.js`, `schemas/shorty-config.schema.json`, the runtime manifests/lockfile and Docker smoke checks. API is `image(localSource, sizes)` returning `src`, `srcset`, `sizes`, `width`, `height`. No new Image component, general transform DSL, browser dependency or change to the synchronous build API. Existing component dataSchema validation and transactional publication remain authoritative.

Actual defaults: opt-in disabled; widths 320/640/960/1280/1920; quality 80; publishOriginals true. WebP alpha quality 100/effort 4, auto-orientation and sRGB. Same source bytes/options share derivative files. Source-only publication affects only requested rasters and rejects known raw references; unrequested originals are retained. The utility has no per-image widths/quality override and requires explicit raster sizes. Details and limits are in the rendering/configuration docs.

### Reference method

Two independent exports of the same reference project revision were built using the same candidate Docker runtime. The baseline uses unchanged templates/data and disabled optimisation. The optimized copy only enables image settings, adopts the utility in the existing Image template and supplies optional layout-owned sizes through its media schemas/data. It does not change content, source assets, crop/overlay, styles or component structure.

Sizes reflect the existing 1240px container, 1/2/4-column card grids, banner widths, 58px avatars and brand slots; crop expansion and cover aspect-ratio demands are included. Standalone media uses the copy's explicit full-width fallback. This adaptation is test-project work, not an automatic Core inference mechanism.

Both production runs are complete fresh encodes, not cached-derivative benchmarks. Times include Docker startup. Repeated outputs are byte-identical within each mode:

| Measure | Baseline | Optimized |
|---|---:|---:|
| Production bytes | 153,551,927 | 17,837,554 |
| Production MiB | 146.439 | 17.011 |
| Files | 122 | 228 (143 WebP derivatives) |
| Build run 1 | 3.792 s | 35.465 s |
| Build run 2 | 4.235 s | 38.900 s |
| Desktop initial transfer | 50,463,898 B | 586,980 B |
| Desktop complete-scroll transfer | 143,507,794 B | 1,123,890 B |
| Mobile initial transfer | 15,665,043 B | 476,400 B |
| Mobile complete-scroll transfer | 143,507,025 B | 1,269,948 B |

Folder reduction: **88.38%**. Desktop initial/full transfer reduction: **98.84% / 99.22%**. Mobile initial/full: **96.96% / 99.12%**. Folder size and browser-selected transfer are different measurements: browsers download one selected variant, not the complete variant set. The optimized folder still contains 9,934,347 JPEG bytes and 92,081 PNG bytes not removed by managed source-only publication. No unsafe global pruning or claim of zero unused assets.

Browser method: local Python HTTP server, separate fresh URL prefixes for baseline/optimized and desktop/mobile, Chrome at 1440×900 and 390×844, **DPR 1**. Temporary QA copies expose Resource Timing via a local measurement button; transfer sums navigation and resource `transferSize`, including headers. Original build outputs were not instrumented. All sections were scrolled through, not merely jumped to the bottom. These are local byte measurements, not WAN/load-time/Lighthouse/LCP benchmarks; browser lazy-loading thresholds and cache reuse affect results.

All four full-scroll runs loaded **91/91 image elements with zero broken images**. No captured console errors/warnings. Desktop section geometry is identical, height 8001px; mobile height is unchanged at 22007px, neither has horizontal overflow. Hero selection is 1920px desktop / 640px mobile; first cropped deal 1280 / 960; a New Arrival image 320 / 640. These are encoded widths from selected URLs, not density-corrected `naturalWidth` values. Larger mobile card slots can legitimately select larger variants than desktop cards.

Direct browser comparisons of Hero, product photos/crops and brand images found no conspicuous colour, orientation, crop or sharpness regressions at tested sizes. This is not pixel identity or a universal quality guarantee: WebP is lossy. DPR 2/3 and unusually large Retina slots were not visually qualified; adjust the project width list if needed rather than upscaling. SVG bytes remain unchanged; alpha (including alpha values 0/128/255) and EXIF orientation have targeted tests. No second Figma filter/crop operation is performed.

The baseline's 122 production files are byte-identical to the saved reference project reference output. Both copies retain original image SHA-256 values. The optimized development build, including the component page/Inspector, succeeds. The reference project repository, Starter Kit and Importer are unchanged.

### Installation and limitations

Sharp is pinned to 0.35.6 only in the build runtime; the host package still has no production Node dependencies. Docker's locked `npm ci --ignore-scripts` installed the Linux ARM64/musl binaries successfully. A second fresh installation inside Docker produced byte-identical WebP output to the image's first installation. Existing published runtime tags were not overwritten; candidate images use local `shorty-image-qa` tags. Production Docker tests exercise the new encoder; host Docker-E2E also checks the existing published base runtime for backwards compatibility.

Animated WebP and PNG animation declarations (APNG acTL) are rejected rather than reduced to a first frame. Named pipes and other nonregular sources are rejected without blocking.

No persistent derivative cache is implemented; repeated development builds may be expensive. AVIF, animated output, remote image services, arbitrary CSS/JS execution analysis and cross-platform byte guarantees remain outside scope. Native qualification on x64/other platforms remains open. Missing layout sizes or dynamic backend asset references require project decisions. Original fonts, destinations and business integrations in reference project remain unrelated existing limitations.



### Final verification

- **131/131 Host tests**, zero failures/skips, including the explicitly enabled Docker end-to-end integration. Its immutable published runtime tag was preserved; this checks launcher/installation/serve/backwards compatibility, while the candidate runtime is qualified separately below.
- **95/95 Docker test-target tests**, zero failures, including **11 image-specific tests**. Coverage: PNG alpha 0/128/255; JPEG orientation; static WebP; unchanged SVG; capped widths/no enlargement; component-owned sources; duplicate bytes; deterministic rebuilds; absent/invalid sizes and URLs; malformed/animated input (including APNG declarations); reserved paths; symlinks/nonregular files; mixed raw references and preservation of the prior output.
- A fresh locked Docker `npm ci --ignore-scripts` and a second WebP encode matched the first installation's bytes. Current candidate runtime-final and test targets both build successfully.
- Isolated reference project: 30 components and project validate; production builds repeated byte-identically; development component page/Inspector builds successfully; the disabled baseline matches all 122 saved reference output files.
- `git diff --check` passes. All pre-existing unrelated Core work remains unchanged; existing README content is preserved before the appended feature section. reference project, Starter Kit and Importer Git states are unchanged. No staging, commit, version bump or push.

This completes the scoped first production image optimiser. The measured reduction is substantial; the main remaining engineering tradeoff is repeated encoding time (35–39 s in this example), which may justify a separately scoped cache later. The reference project reference is deliberately not upgraded or overwritten by this implementation.

Final runtime rebuild verification: all 228 files remain byte-identical to the measured optimized output; additional full encode 29.251 s. All 63 published SVG files match the baseline bytes.


### Follow-up backlog: derivative cache

Not implemented in this change: persist generated derivatives between builds and
reuse unchanged variants. Cache invalidation must include source bytes, effective
optimization parameters (widths, quality, format/orientation handling) and encoder
version. CSS-, template- and JSON-only edits should not trigger fresh encoding
when image requests and sources are unchanged. Keep this inside the existing
image pipeline; preserve source assets and transactional output safety.


## Git snapshot acceptance (2026-12-02)

Image implementation: `f9dbb635e2ffb50b3abce669ff0c03ad528bfb69`.
Combined image/Inspector source: `55acabc1e5fd9b3dcb16eb474e0c634ae3f64a7e`.
These commits retain unrelated working-copy edits outside the snapshot. No new
release tag or automatic consumer upgrade is introduced.

A separate clean clone of the combined source was qualified. Runtime dependencies
were freshly installed from the lock with `npm ci --prefix docker/runtime
--ignore-scripts` (22 packages, zero reported vulnerabilities). Host tests need
Node dependencies available at the repository node_modules lookup location and
PHP/Twig vendor dependencies; the native run used the installed dependencies and
existing vendor tooling. The independent Docker build installs its own locked
Node/PHP tooling and requires no historical QA directory or customer project.

- Docker test target: 102 passed, zero failed/skipped. Production runtime builds.
- Full Host suite with Docker-E2E explicitly enabled: 137 passed, one failed,
  zero skipped. E2E times out after 60 seconds during Starter-Kit installation,
  before Inspector serve. This also occurred with the prior published Core
  `896fb40bfdaad3fe9658ab7a90f71199bbb48c0a`. Minimal containers without bind
  mounts run; minimal repository bind-mount probes stall. Evidence points to the
  local Docker file-sharing environment, not an image/Inspector regression.
  The full Docker-E2E acceptance remains OPEN; no Docker settings were changed.
- Isolated existing reference project test copy: all 30 components/project validate;
  development build 26.692 s; production builds 24.187 / 23.448 s. All 228 output
  files match each other and the previous optimized output byte-for-byte.
  Original assets remain unchanged; Inspector resources appear only in development.
- Clean-clone Git status and git diff --check pass. Temporary test tools/output
  and dependency directories are not committed. External repositories remain unchanged.

Image derivative caching (source bytes + effective parameters + encoder version)
and AVIF remain deferred. Before claiming full Docker workflow acceptance on this
machine, restore working Docker bind mounts and repeat the existing E2E without
weakening tests. Existing measured production savings remain valid; this unresolved
environment check is not a promise of universal platform qualification.
