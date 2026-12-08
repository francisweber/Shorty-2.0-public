# Shorty 2.0

**Form follows function. Code makes it work.**

**An AI-assisted, component-based, CMS-independent frontend development platform.**

Shorty gives developers and their AI agents a shared way to build, review, and hand off reusable frontends. Use the same component model for projects that will be integrated into a CMS or backend and for standalone static websites. Shorty Core also works with a fully manual workflow.

## Two ways to start

### Start with Figma

Use the published [Shorty Figma Importer](https://github.com/francisweber/shorty-figma-importer-public) to turn a prepared design capture and explicit mappings into editable Shorty components and page compositions. A developer and an AI agent interpret the design together. The importer generates a source bundle, and the developer reviews it before integrating it into a project.

### Start from scratch

Build with your own components and use the [Shorty Starter Kit](https://github.com/francisweber/Shorty-Starter-Kit) for reusable UI such as buttons, icons, and form controls. The kit is a separately maintained public development preview with no formal release yet. See the [Starter Kit guide](docs/08-starter-kit-installation.md#optional-starter-kit) for local installation and reuse details.

```mermaid
flowchart TD
    Figma["Start with Figma: Shorty Figma Importer"]
    Kit["Start from scratch: Shorty Starter Kit"]
    Core["Shorty Core: compose, preview, validate, and build"]
    Figma --> Core
    Kit --> Core
```

## What Core provides

- **Reusable components.** Keep Twig templates, SCSS, optional JavaScript, and JSON data contracts together. Compose pages from project-owned components with explicit inputs.
- **Responsive layout.** Use an editable CSS Grid and Subgrid foundation with project-defined breakpoints, columns, and gutters.
- **Browser previews.** Review rendered component examples on the Component Page. The Inspector shows the active grid and reports placement problems and Subgrid overflow on supported layouts. Live Reload picks up source changes in the development server.
- **Validation.** Check project configuration, page data, and component metadata before building. The build also validates component instance data referenced by templates.
- **Image optimisation.** Opt in to responsive WebP variants at build time while keeping the original source images.
- **Static output.** Build HTML, CSS, JavaScript, assets, and an XML sitemap. The generated site can be hosted without Shorty, PHP, Node.js, or Docker.

## Quick Start: Shorty 2.0.0

You need Git with HTTPS access to GitHub, Node.js 24 or later, npm 10.2.0 or later, and a running Docker Engine. The commands below use Mise to select Node.js 24.22.2. PHP and Composer are provided by the Docker build environment. The workflow has been verified on macOS with Apple Silicon.

### Initialise a project

The public Core commit below is also the pin used by the Figma Importer. Start with a new website directory. `shorty init` creates a minimal page and an editable grid foundation, installs Shorty in the project, and records the exact Git commit in the npm lockfile.

```sh
export SHORTY_CORE_COMMIT=02770d9b899e569da9b0ddb4594f2a64c473e69c
SHORTY_BOOTSTRAP_DIR="$(mktemp -d)"
SHORTY_SITE_DIR="$HOME/Sites/my-shorty-site"

git clone --no-checkout \
  https://github.com/francisweber/Shorty-2.0-public.git "$SHORTY_BOOTSTRAP_DIR"
git -C "$SHORTY_BOOTSTRAP_DIR" checkout --detach "$SHORTY_CORE_COMMIT"

mkdir -p "$HOME/Sites"
mkdir "$SHORTY_SITE_DIR" &&
  mise exec node@24.22.2 -- node \
    "$SHORTY_BOOTSTRAP_DIR/bin/shorty.js" init "$SHORTY_SITE_DIR" &&
  cd "$SHORTY_SITE_DIR"
```

Set `site.url` in `shorty.config.json` to the canonical HTTP(S) base URL of your website before validating or building. Shorty uses it to generate absolute sitemap URLs.

### Build and preview

From the website project directory, install from the lockfile and build the pinned Docker image explicitly. Then validate, build, and start the development server.

```sh
mise exec node@24.22.2 -- npm ci
mise exec node@24.22.2 -- npm exec -- shorty image build
mise exec node@24.22.2 -- npm exec -- shorty validate
mise exec node@24.22.2 -- npm exec -- shorty build
mise exec node@24.22.2 -- npm exec -- shorty serve
```

The build writes to `dist/` by default. Preview the site at [http://127.0.0.1:3000/](http://127.0.0.1:3000/) and open [the Component Page](http://127.0.0.1:3000/components.html) as you add components. Press Ctrl+C to stop the server. Project commands use the locally built image.

## Documentation

- [Component system and Inspector](docs/03-component-system.md) and [shared Grid Foundation](docs/decisions/ADR-0018-shared-layout-foundation.md)
- [Project configuration](docs/07-project-configuration.md) and [data and rendering](docs/04-data-and-rendering.md)
- [CLI commands and contracts](docs/06-machine-readable-tooling-contracts.md#610-initial-command-surface) and [Docker runtime](docker/runtime/README.md)
- [Starter Kit installation](docs/08-starter-kit-installation.md) and [Figma Importer workflow](https://github.com/francisweber/shorty-figma-importer-public/blob/main/docs/WORKFLOW.md)
- [Architecture](docs/02-architecture.md), [decision records](docs/decisions/), and [roadmap](docs/05-roadmap.md)

## License

Shorty Core is licensed under the [MIT License](LICENSE). Third-party build dependencies retain their respective licenses. See [Third-Party Notices](THIRD-PARTY-NOTICES.md).
