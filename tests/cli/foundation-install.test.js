const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { parseCommand, buildDockerArgs } = require("../../bin/shorty");
const { installFoundation } = require("../../src/core/project/foundation-installer");
const { GRID_FOUNDATION_FILES, readGridFoundationFiles } = require("../../src/core/project/starter-template");
const { loadProject } = require("../../src/core/project/project-loader");

function fixture(context) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-foundation-install-"));
    context.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, "shorty.config.json"), JSON.stringify({
        configVersion: 1, project: { name: "foundation-test" }, site: { url: "https://example.test/" }
    }));
    const project = loadProject({ projectRoot: root });
    return { root, project, styles: path.join(root, "assets", "styles") };
}

test("install foundation parses as non-interactive Docker work without a catalog mount", (context) => {
    const { root } = fixture(context);
    const parsed = parseCommand(["install", "foundation"]);
    assert.deepEqual(parsed.installation, { target: "foundation" });
    assert.ok(parseCommand(["install", "foundation", "--all"]).error);
    const dockerArgs = buildDockerArgs({ command: "install", args: parsed.args, installation: parsed.installation,
        projectRoot: root, image: "shorty:test", platform: "win32" });
    assert.ok(dockerArgs.includes("foundation"));
    assert.equal(dockerArgs.some((arg) => String(arg).includes("/starter-kit")), false);
    assert.equal(dockerArgs.includes("-it"), false);
});

test("container CLI installs the shared foundation without a Starter-Kit source", (context) => {
    const { root } = fixture(context);
    const cli = path.resolve(__dirname, "../../bin/shorty-container.js");
    const result = spawnSync(process.execPath, [cli, "install", "foundation"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /6 Dateien ergänzt/);
    assert.ok(fs.existsSync(path.join(root, "assets/styles/_variables.scss")));
});

test("installs a complete or partial foundation and skips identical files idempotently", (context) => {
    const { project, styles } = fixture(context);
    let report = installFoundation(project);
    assert.equal(report.installed.length, GRID_FOUNDATION_FILES.length);
    assert.deepEqual(report.skipped, []);
    report = installFoundation(project);
    assert.deepEqual(report.installed, []);
    assert.deepEqual(report.skipped.sort(), [...GRID_FOUNDATION_FILES].sort());

    const second = fixture(context);
    fs.mkdirSync(second.styles, { recursive: true });
    fs.writeFileSync(path.join(second.styles, "base.scss"), readGridFoundationFiles()["assets/styles/base.scss"]);
    report = installFoundation(second.project);
    assert.equal(report.installed.length, GRID_FOUNDATION_FILES.length - 1);
    assert.deepEqual(report.skipped, ["base.scss"]);
});

test("reports all base and variables conflicts before writing any missing files", (context) => {
    const { project, styles } = fixture(context);
    fs.mkdirSync(styles, { recursive: true });
    fs.writeFileSync(path.join(styles, "base.scss"), "customer base\n");
    fs.writeFileSync(path.join(styles, "_variables.scss"), "customer variables\n");
    assert.throws(() => installFoundation(project), (error) => {
        assert.match(error.message, /base\.scss/);
        assert.match(error.message, /_variables\.scss/);
        assert.match(error.message, /keine Dateien wurden geschrieben/);
        return true;
    });
    assert.deepEqual(fs.readdirSync(styles).sort(), ["_variables.scss", "base.scss"]);
});

test("rejects symlinked destination paths and rolls back only files created during a write failure", (context) => {
    const linked = fixture(context);
    fs.symlinkSync(os.tmpdir(), path.join(linked.root, "assets"));
    assert.throws(() => installFoundation(linked.project), /Unsicherer Installationspfad/);

    const target = fixture(context);
    const originalWrite = fs.writeFileSync;
    context.mock.method(fs, "writeFileSync", (file, data, ...rest) => {
        if (typeof file === "number" && String(data).includes("$grid")) throw new Error("simulated write failure");
        return originalWrite(file, data, ...rest);
    });
    assert.throws(() => installFoundation(target.project), /simulated write failure/);
    assert.equal(fs.existsSync(path.join(target.root, "assets")), false);
});

test("installed foundation compiles through the runtime Sass compiler", (context) => {
    const { project, styles } = fixture(context);
    installFoundation(project);
    const sass = require("sass");
    const result = sass.compile(path.join(styles, "base.scss"));
    assert.match(result.css, /\.container/);
    assert.match(result.css, /\.col-12/);
});
