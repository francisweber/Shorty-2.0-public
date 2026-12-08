const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const CLI_PATH = path.resolve(__dirname, "../../bin/shorty-container.js");
const GRID_FOUNDATION_SOURCE = path.resolve(__dirname, "../../src/core/project/grid-foundation/assets/styles");
const GRID_FOUNDATION_FILES = [
    "base.scss",
    "_variables.scss",
    "_grid.scss",
    "_reset.scss",
    "_colors.scss",
    "_typography.scss"
];

function runInit(cwd, args = []) {
    return spawnSync(process.execPath, [CLI_PATH, "init", ...args], {
        cwd,
        encoding: "utf8"
    });
}

function runCommand(cwd, command, args = []) {
    return spawnSync(process.execPath, [CLI_PATH, command, ...args], {
        cwd,
        encoding: "utf8"
    });
}

test("init creates a project configuration and all standard directories", (context) => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-init-"));
    const target = path.join(parent, "my-new-project");
    context.after(() => fs.rmSync(parent, { recursive: true, force: true }));

    const result = runInit(parent, [target]);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Shorty-Projekt "My New Project" wurde initialisiert/);
    assert.match(result.stdout, /Scaffold-Dateien \(Basislayout, minimale Beispielseite, Seitendaten und gemeinsame SCSS-Grid-Foundation\)/);
    assert.doesNotMatch(result.stdout, /Styleguide|Button|Formular|Komponenten/);

    const config = JSON.parse(
        fs.readFileSync(path.join(target, "shorty.config.json"), "utf8")
    );

    assert.deepEqual(config, {
        configVersion: 1,
        project: { name: "My New Project" },
        site: { url: "" }
    });

    assert.equal(fs.existsSync(path.join(target, "shorty.lock.json")), false);

    assert.equal(fs.existsSync(path.join(target, "pages", "home", "home.tpl")), true);
    assert.equal(fs.existsSync(path.join(target, "data", "pages", "home", "page.json")), true);
    assert.equal(fs.existsSync(path.join(target, "layouts", "base.tpl")), true);
    for (const filename of GRID_FOUNDATION_FILES) {
        const targetFile = path.join(target, "assets", "styles", filename);
        const sourceFile = path.join(GRID_FOUNDATION_SOURCE, filename);
        assert.equal(fs.readFileSync(targetFile, "utf8"), fs.readFileSync(sourceFile, "utf8"), filename);
    }
    assert.equal(fs.existsSync(path.join(target, "pages", "styleguide")), false);
    assert.deepEqual(fs.readdirSync(path.join(target, "components")), []);
    assert.equal(fs.existsSync(path.join(target, "assets", "styles", "_tokens.scss")), false);

    for (const directory of [
        "components",
        "pages",
        "layouts",
        "data",
        "assets",
        "schemas",
        "dist"
    ]) {
        assert.equal(
            fs.statSync(path.join(target, directory)).isDirectory(),
            true,
            `Expected directory ${directory} to exist`
        );
    }

    config.site.url = "https://example.test/";
    fs.writeFileSync(path.join(target, "shorty.config.json"), `${JSON.stringify(config, null, 2)}\n`);
    const validation = runCommand(target, "validate");
    assert.equal(validation.status, 0, validation.stderr);

    const firstBuild = runCommand(target, "build");
    assert.equal(firstBuild.status, 0, firstBuild.stderr);
    const cssPath = path.join(target, "dist", "assets", "styles", "base.css");
    const firstCss = fs.readFileSync(cssPath, "utf8");
    assert.match(firstCss, /repeat\(12,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(firstCss, /\.col-12\s*\{/);
    assert.match(firstCss, /\.md-full\s*\{/);
    assert.match(firstCss, /\.lg-full\s*\{/);
    assert.match(firstCss, /@media\s*\(min-width:\s*768px\)/);
    assert.match(firstCss, /@media\s*\(min-width:\s*1200px\)/);
    assert.doesNotMatch(firstCss, /\.(tablet|desktop)-full/);

    const variablesPath = path.join(target, "assets", "styles", "_variables.scss");
    const originalVariables = fs.readFileSync(variablesPath, "utf8");
    const updatedVariables = originalVariables.replace("columns: 12", "columns: 16");
    assert.notEqual(updatedVariables, originalVariables, "the example grid map must expose its column count");
    fs.writeFileSync(variablesPath, updatedVariables);
    const secondBuild = runCommand(target, "build");
    assert.equal(secondBuild.status, 0, secondBuild.stderr);
    const rebuiltCss = fs.readFileSync(cssPath, "utf8");
    assert.match(rebuiltCss, /repeat\(16,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(rebuiltCss, /\.col-16\s*\{/);
    assert.doesNotMatch(rebuiltCss, /\.col-17\s*\{/);
});

test("init refuses to overwrite an existing project configuration", (context) => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-init-existing-"));
    const target = path.join(parent, "existing-project");
    fs.mkdirSync(target);
    fs.writeFileSync(
        path.join(target, "shorty.config.json"),
        '{"configVersion":1,"project":{"name":"Keep Me"},"site":{"url":"https://example.test/"}}\n'
    );
    context.after(() => fs.rmSync(parent, { recursive: true, force: true }));

    const result = runInit(parent, [target]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /existiert bereits/);
    assert.equal(
        JSON.parse(fs.readFileSync(path.join(target, "shorty.config.json"), "utf8")).project.name,
        "Keep Me"
    );
});

test("init refuses an existing Shorty version file without changing project files", (context) => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-init-existing-lock-"));
    const target = path.join(parent, "locked-project");
    const lockPath = path.join(target, "shorty.lock.json");
    const lockContent = '{"lockVersion":1,"shortyVersion":"2.0.0"}\n';
    fs.mkdirSync(target);
    fs.writeFileSync(lockPath, lockContent);
    context.after(() => fs.rmSync(parent, { recursive: true, force: true }));

    const result = runInit(parent, [target]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Shorty-Versionsdatei existiert bereits/);
    assert.match(result.stderr, /shorty\.lock\.json/);
    assert.doesNotMatch(result.stderr, /ReferenceError/);
    assert.equal(fs.readFileSync(lockPath, "utf8"), lockContent);
    assert.equal(fs.existsSync(path.join(target, "shorty.config.json")), false);
    assert.deepEqual(fs.readdirSync(target), ["shorty.lock.json"]);
});

test("init refuses a standard directory path occupied by a file", (context) => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-init-conflict-"));
    const target = path.join(parent, "conflicting-project");
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, "components"), "not a directory");
    context.after(() => fs.rmSync(parent, { recursive: true, force: true }));

    const result = runInit(parent, [target]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Standardpfad ist bereits als Datei vorhanden/);
    assert.equal(fs.existsSync(path.join(target, "shorty.config.json")), false);
});

test("init preserves an existing Grid Foundation file and creates no competing styles", (context) => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-init-grid-conflict-"));
    const target = path.join(parent, "existing-grid-project");
    const styles = path.join(target, "assets", "styles");
    const protectedFile = path.join(styles, "_grid.scss");
    const original = "// Existing project-owned grid.\n";
    fs.mkdirSync(styles, { recursive: true });
    fs.writeFileSync(protectedFile, original);
    context.after(() => fs.rmSync(parent, { recursive: true, force: true }));

    const result = runInit(parent, [target]);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Starterdatei existiert bereits: assets[\\/]styles[\\/]_grid\.scss/);
    assert.equal(fs.readFileSync(protectedFile, "utf8"), original);
    assert.equal(fs.existsSync(path.join(styles, "base.scss")), false);
    assert.equal(fs.existsSync(path.join(styles, "_variables.scss")), false);
    assert.equal(fs.existsSync(path.join(target, "shorty.config.json")), false);
});

test("init rolls back files created before a Grid Foundation write failure", (context) => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-init-grid-rollback-"));
    const target = path.join(parent, "rollback-project");
    const assets = path.join(target, "assets");
    const styles = path.join(assets, "styles");
    const sentinel = path.join(target, "project-note.txt");
    fs.mkdirSync(styles, { recursive: true });
    fs.writeFileSync(sentinel, "keep this project file\n");
    fs.chmodSync(styles, 0o555);
    context.after(() => {
        fs.chmodSync(styles, 0o755);
        fs.rmSync(parent, { recursive: true, force: true });
    });

    const result = runInit(parent, [target]);
    fs.chmodSync(styles, 0o755);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Fehler beim Initialisieren des Projekts/);
    assert.equal(fs.readFileSync(sentinel, "utf8"), "keep this project file\n");
    assert.deepEqual(fs.readdirSync(target).sort(), ["assets", "project-note.txt"]);
    assert.deepEqual(fs.readdirSync(assets), ["styles"]);
    assert.deepEqual(fs.readdirSync(styles), []);
});
