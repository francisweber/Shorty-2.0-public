# Shorty Docker Runtime Image

The Dockerfile in this directory builds Shorty's local runtime image. The normal `shorty image build` command uses the installed Shorty package as its build context; it does not copy the active website project into the image and does not pull or publish an image. The image tag is tied to the installed Shorty version and Git commit. Images are rebuilt only after the explicit `shorty image build` command; normal `validate`, `build`, and `serve` commands do not update them.

## Runtime toolchain

- Node.js `24.22.2` and npm `12.2.2` are installed in the image.
- PHP `8.5.12` runs the Twig worker.
- `package.json` and `package-lock.json` pin the container-side AJV and Sass dependencies.
- `composer.json` and `composer.lock` pin Twig and its PHP dependencies.
- Composer `2.11.1` is downloaded only during image construction. `scripts/prepare.js` verifies its SHA-256 checksum, installs the locked Composer dependencies without development packages, and checks Twig's autoloader.
- The final runtime runs as UID/GID `1000:1000` and receives the website project as a host bind mount. Generated output is written to that host project.

The PHP worker loads the Composer autoloader from `docker/runtime/vendor/autoload.php` in the image.

## Build targets and contexts

The default `runtime-final` target is the image used by `shorty validate`, `shorty build`, and `shorty serve`. The host launcher builds it locally only when the user runs `shorty image build`. It does not use a registry or a moving `latest` tag.

The `test` target runs all container-suitable tests via `npm run test:container` (`tests/cli/` and `tests/core/`). This includes rendering, nested components, validation, assets, installation, init/serve and runtime preparation. Build it from the full Shorty repository checkout, for example:

```sh
docker build --target test --file docker/runtime/Dockerfile .
```

The test target copies `tests/` from that repository context. Tests are intentionally excluded from the normal npm package installed in a website project, so the test target is not buildable from the installed website package. The regular `runtime-final` target remains buildable from that package without tests.

## Complete test coverage: host plus container

`tests/host/` contains the host launcher/bootstrap tests (Git required) and the
Docker end-to-end/identity tests (Git checkout and Docker daemon required).
They deliberately do not run inside the runtime image. The production runtime
needs neither Git nor a Docker client/socket. No test cases were removed.

From the full Core checkout, run the complete suite on the host:

```sh
mise exec node@24.22.2 -- sh -c 'npm_config_cache=/private/tmp/shorty-npm-cache npm test'
# Full qualification: explicitly enable E2E and supply the matching local image.
SHORTY_DOCKER_INTEGRATION=1 SHORTY_IMAGE=shorty-runtime:2.0.0-<full-commit-sha> mise exec node@24.22.2 -- sh -c 'npm_config_cache=/private/tmp/shorty-npm-cache npm test'
```

The first command includes all three test directories but skips the opt-in Docker
E2E case. Only the second command qualifies E2E; its image must already exist and
match the checkout's HEAD/version/labels. Follow it with the `--target test` build
above to test the runtime subset under the pinned container toolchain. A passing
container subset alone is not full Core qualification.

For Grid Foundation acceptance at commit `b3d6c0c1afc5b6edf060add16a2a9c4b9372367f`,
the Host suite passed **157 tests, 0 failed, 1 skipped** and the Docker test
target passed **116 tests, 0 failed, 0 skipped**. The opted-in Runtime E2E
acceptance remains open until the commit-matched image is built from a temporary
Shorty project and the integration test passes. Loopback access is required by
Host tests; the Docker daemon is required for the image build and E2E. A writable
temporary npm cache avoids reliance on host-global npm cache permissions.

Run the Docker test group independently from the Core checkout:

```sh
mise exec node@24.22.2 -- sh -c 'npm_config_cache=/private/tmp/shorty-npm-cache npm run test:container'
```

Build the E2E image with `shorty image build` from a temporary project initialized
with this Core commit (do not use a customer project), then run the test from the
Core checkout with `SHORTY_DOCKER_INTEGRATION=1` and
`SHORTY_IMAGE=shorty-runtime:2.0.0-b3d6c0c1afc5b6edf060add16a2a9c4b9372367f`.

New host-dependent tests belong in `tests/host/`; runtime tests belong in
`tests/cli/` or `tests/core/`. `npm test` automatically discovers both categories.
No test-name filters or additional environment-dependent skips are introduced.


## Optional image encoder

The runtime manifests lock **Sharp 0.35.6**, including platform-specific optional packages. Use the existing `npm ci --ignore-scripts` image construction; do not omit optional dependencies. Runtime build/final smoke checks require the WebP codec, and the Docker test target exercises encoding, alpha, orientation, component assets, determinism and failure handling. No Homebrew utilities, PHP GD or host image tools are needed.

The implemented image feature is opt-in through `shorty.config.json`; see [project configuration](../../docs/07-project-configuration.md). Sharp is a build tool, not a dependency of the published static website. Linux ARM64/musl was exercised here with a fresh locked installation; other supported architectures still need native qualification rather than an assumed cross-platform byte identity.
