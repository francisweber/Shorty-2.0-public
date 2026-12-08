const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const sass = require("sass");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { buildDockerArgs, parseCommand } = require("../../bin/shorty");
const { loadProject } = require("../../src/core/project/project-loader");
const { readStarterKit, installStarterKit } = require("../../src/core/project/starter-kit-installer");
const { readGridFoundationFiles } = require("../../src/core/project/starter-template");
const { withStarterKitReadline, confirmStarterKitInstall } = require("../../src/core/project/starter-kit-prompts");
const { createStarterKit, put } = require("../fixtures/starter-kit");

function fixture(context) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "shorty-installer-"));
    context.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const target = path.join(root, "target");
    const source = path.join(root, "source");
    const catalog = createStarterKit(source);
    put(target, "shorty.config.json", { configVersion: 1, project: { name: "test" }, site: { url: "" } });
    put(target, "assets/styles/base.scss", "/* existing */");
    const install = (options = { components: ["card"] }) =>
        installStarterKit(loadProject({ projectRoot: target, allowUnsetSiteUrl: true }), readStarterKit(source), options);
    return { target, source, catalog, install };
}

function addDesignValues({ source, target, catalog }) {
    catalog.foundation.files = ["assets/styles/_form-controls.scss"];
    put(source, "assets/styles/_form-controls.scss", "/* shared mixins */\n");
    const designValues = [
        ["_variables.scss", ":root { --space-1: .25rem; --radius-small: .25rem; }\n"],
        ["_colors.scss", ":root { --color-brand: #123456; }\n"],
        ["_typography.scss", ":root { --font-body: sans-serif; }\n"],
    ];
    catalog.foundation.designValues = designValues.map(([filename]) => ({
        source: `assets/styles/design-values/${filename}`,
        target: `assets/styles/${filename}`,
    }));
    put(source, "starter-kit.json", catalog);
    for (const [filename, contents] of designValues) put(source, `assets/styles/design-values/${filename}`, contents);
    const coreFiles = readGridFoundationFiles();
    put(target, "assets/styles/base.scss", coreFiles["assets/styles/base.scss"]);
    for (const filename of ["_variables.scss", "_colors.scss", "_typography.scss", "_grid.scss", "_reset.scss"]) {
        put(target, `assets/styles/${filename}`, coreFiles[`assets/styles/${filename}`]);
    }
    return designValues;
}

test("interactive component selection and confirmation share one Readline session", async () => {
    let created = 0;
    let closed = 0;
    const answers = ["card", "j"];
    const session = { question: async () => answers.shift(), close: () => { closed += 1; } };
    const result = await withStarterKitReadline(async (terminal) => [
        await terminal.question("selection"),
        await terminal.question("confirmation")
    ], { input: {}, output: {}, create: () => { created += 1; return session; } });
    assert.deepEqual(result, ["card", "j"]);
    assert.equal(created, 1);
    assert.equal(closed, 1);
});

test("declining the interactive confirmation never starts the installation transaction", async () => {
    let writes = 0;
    const messages = [];
    const confirmed = await confirmStarterKitInstall({ question: async () => "n" }, async () => { writes += 1; }, (message) => messages.push(message));
    assert.equal(confirmed, false);
    assert.equal(writes, 0);
    assert.deepEqual(messages, ["Installation abgebrochen."]);
});

test("installer CLI separates local source, TTY selection and non-interactive options", (context) => {
    const { target, source } = fixture(context);
    const args = ["install", "starter-kit", "--source", source];
    assert.ok(parseCommand(args).installation);
    for (const suffix of [["--all", "--components", "card"], ["--components", "card,"], ["--all", "--all"]]) {
        assert.ok(parseCommand([...args, ...suffix]).error);
    }
    const dockerArgs = (suffix) => buildDockerArgs({ command: "install", projectRoot: target, image: "image",
        installation: { ...parseCommand([...args, ...suffix]).installation, interactive: true } });
    assert.ok(dockerArgs([]).includes("-it"));
    assert.ok(dockerArgs(["--all"]).includes("-it"));
    assert.ok(!dockerArgs(["--dry-run"]).includes("-it"));
    assert.ok(dockerArgs(["--all"]).some((arg) => arg.endsWith("target=/starter-kit,readonly")));
    const container = path.resolve(__dirname, "../../bin/shorty-container.js");
    const run = (suffix) => spawnSync(process.execPath, [container, ...args, ...suffix], { cwd: target, encoding: "utf8" });
    assert.equal(run([]).status, 2);
    assert.equal(fs.existsSync(path.join(target, "components")), false);
    const result = run(["--all"]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(path.join(target, "components/badge/badge.tpl")));
});

test("selective install includes only requested components and transitive dependencies; dry-run changes nothing", (context) => {
    const { target, install } = fixture(context);
    const before = fs.readdirSync(target, { recursive: true }).sort();
    const preview = install({ components: ["card"], dryRun: true });
    assert.deepEqual(preview.installed, ["icon", "image", "button", "card"]);
    assert.deepEqual(preview.dependencies, ["icon", "image", "button"]);
    assert.ok(preview.files.length > 0);
    assert.deepEqual(fs.readdirSync(target, { recursive: true }).sort(), before);
    const selected = install({ components: ["badge"] });
    assert.deepEqual(selected.installed, ["badge"]);
    assert.ok(!fs.existsSync(path.join(target, "components/button")));
    assert.ok(!fs.existsSync(path.join(target, "components/icon")));
});

test("installer copies foundation, transitive dependencies, component assets and preview instances", (context) => {
    const { target, install } = fixture(context);
    const report = install();
    assert.deepEqual(report.installed, ["icon", "image", "button", "card"]);
    assert.deepEqual(report.dependencies, ["icon", "image", "button"]);
    assert.equal(fs.readFileSync(path.join(target, "assets/styles/base.scss"), "utf8"), "/* existing */");
    for (const file of ["assets/styles/starter-kit.scss", "components/card/assets/card.svg",
        "data/pages/components/components/card.json", "layouts/components/card.tpl", "assets/preview/card.svg"]) {
        assert.ok(fs.existsSync(path.join(target, file)), file);
    }
    assert.ok(!fs.existsSync(path.join(target, "components/badge")));
    assert.equal(install().installed.length, 0);
});

test("installer fills only exact Core design placeholders and preserves the grid map", (context) => {
    const state = fixture(context);
    const values = addDesignValues(state);
    const coreVariables = readGridFoundationFiles()["assets/styles/_variables.scss"];
    const placeholders = Object.fromEntries(["_variables.scss", "_colors.scss", "_typography.scss"].map((filename) => [
        filename, fs.readFileSync(path.join(state.target, "assets/styles", filename)),
    ]));
    const preview = state.install({ components: ["badge"], dryRun: true });
    assert.deepEqual(preview.designValues.map(({ action }) => action), ["initialize", "initialize", "initialize"]);
    for (const [filename, content] of Object.entries(placeholders)) {
        assert.deepEqual(fs.readFileSync(path.join(state.target, "assets/styles", filename)), content);
    }
    assert.ok(preview.files.includes("assets/styles/_variables.scss"));
    const cli = path.resolve(__dirname, "../../bin/shorty-container.js");
    const dryRun = spawnSync(process.execPath, [cli, "install", "starter-kit", "--source", state.source, "--components", "badge", "--dry-run"], {
        cwd: state.target, encoding: "utf8",
    });
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.match(dryRun.stdout, /Designwert assets\/styles\/_variables\.scss: Core-Platzhalter wird einmalig befüllt/);
    assert.match(dryRun.stdout, /Dry-run: keine Dateien geändert/);
    assert.deepEqual(fs.readFileSync(path.join(state.target, "assets/styles/_variables.scss"), "utf8"), coreVariables);

    const report = state.install({ components: ["badge"] });
    const variables = fs.readFileSync(path.join(state.target, "assets/styles/_variables.scss"), "utf8");
    assert.ok(variables.startsWith(coreVariables));
    assert.match(variables, /--space-1: \.25rem;/);
    assert.deepEqual(report.designValues.map(({ action }) => action), ["initialize", "initialize", "initialize"]);
    assert.equal(fs.readFileSync(path.join(state.target, "assets/styles/_colors.scss"), "utf8"), values[1][1]);
    assert.equal(fs.readFileSync(path.join(state.target, "assets/styles/_typography.scss"), "utf8"), values[2][1]);
    const css = sass.compile(path.join(state.target, "assets/styles/base.scss"), {
        loadPaths: [path.join(state.target, "assets/styles")],
    }).css;
    assert.match(css, /--color-brand:\s*#123456/);
    assert.match(css, /--font-body:\s*sans-serif/);
    assert.match(css, /--space-1:\s*\.25rem/);
});

test("installer adds missing design files and is idempotent on a repeated install", (context) => {
    const state = fixture(context);
    const values = addDesignValues(state);
    for (const filename of ["_variables.scss", "_colors.scss", "_typography.scss"]) {
        fs.unlinkSync(path.join(state.target, "assets/styles", filename));
    }
    const report = state.install({ components: ["badge"] });
    assert.deepEqual(report.designValues.map(({ action }) => action), ["add", "add", "add"]);
    const variables = fs.readFileSync(path.join(state.target, "assets/styles/_variables.scss"), "utf8");
    assert.ok(variables.startsWith(readGridFoundationFiles()["assets/styles/_variables.scss"]));
    assert.match(variables, /--space-1: \.25rem;/);
    for (const [filename, contents] of values) {
        if (filename !== "_variables.scss") {
            assert.equal(fs.readFileSync(path.join(state.target, "assets/styles", filename), "utf8"), contents);
        }
    }
    const repeated = state.install({ components: ["badge"] });
    assert.deepEqual(repeated.designValues.map(({ action }) => action), ["identical", "identical", "identical"]);
    assert.equal(repeated.files.some((file) => file.startsWith("assets/styles/_")), false);
});

test("installer preserves edited design files and reports conflicts without merging them", (context) => {
    const state = fixture(context);
    addDesignValues(state);
    const variablesPath = path.join(state.target, "assets/styles/_variables.scss");
    const colorsPath = path.join(state.target, "assets/styles/_colors.scss");
    const customVariables = readGridFoundationFiles()["assets/styles/_variables.scss"].replace("columns: 12,", "columns: 16,");
    const customColors = "// project-owned colors\n";
    fs.writeFileSync(variablesPath, customVariables);
    fs.writeFileSync(colorsPath, customColors);

    const report = state.install({ components: ["badge"] });
    assert.deepEqual(report.designValueConflicts.map(({ target }) => target), [
        "assets/styles/_variables.scss", "assets/styles/_colors.scss",
    ]);
    assert.equal(fs.readFileSync(variablesPath, "utf8"), customVariables);
    assert.equal(fs.readFileSync(colorsPath, "utf8"), customColors);
    assert.equal(report.designValues[2].action, "initialize");
});

test("installer protects a design file changed after preflight", (context) => {
    const state = fixture(context);
    addDesignValues(state);
    const preview = state.install({ components: ["badge"], dryRun: true });
    assert.equal(preview.designValues[1].action, "initialize");
    const colorsPath = path.join(state.target, "assets/styles/_colors.scss");
    const changedAfterPreflight = "// changed by project owner after preflight\n";
    fs.writeFileSync(colorsPath, changedAfterPreflight);

    const applied = state.install({ components: ["badge"] });
    assert.equal(applied.designValues[1].action, "conflict");
    assert.equal(fs.readFileSync(colorsPath, "utf8"), changedAfterPreflight);
    assert.ok(fs.existsSync(path.join(state.target, "components/badge/badge.tpl")));
});

test("installer reports missing shared-grid prerequisites and leaves design files alone", (context) => {
    const state = fixture(context);
    addDesignValues(state);
    for (const filename of ["_variables.scss", "_colors.scss", "_typography.scss", "_grid.scss", "_reset.scss"]) {
        fs.unlinkSync(path.join(state.target, "assets/styles", filename));
    }
    const report = state.install({ components: ["badge"] });
    assert.deepEqual(report.missingDesignPrerequisites.sort(), ["assets/styles/_grid.scss", "assets/styles/_reset.scss"]);
    assert.deepEqual(report.designValues.map(({ action }) => action), ["blocked", "blocked", "blocked"]);
    for (const filename of ["_variables.scss", "_colors.scss", "_typography.scss"]) {
        assert.equal(fs.existsSync(path.join(state.target, "assets/styles", filename)), false);
    }
});

test("variables design values cannot introduce a second grid configuration", (context) => {
    const state = fixture(context);
    addDesignValues(state);
    put(state.source, "assets/styles/design-values/_variables.scss", "$grid: (columns: 16);\n");
    assert.throws(() => state.install({ components: ["badge"] }), /dürfen keine Grid-Konfiguration enthalten/);
    assert.equal(fs.readFileSync(path.join(state.target, "assets/styles/_variables.scss"), "utf8"),
        readGridFoundationFiles()["assets/styles/_variables.scss"]);
    assert.equal(fs.existsSync(path.join(state.target, "components")), false);
});

test("installer rolls back placeholder replacements when a later write fails", (context) => {
    const state = fixture(context);
    addDesignValues(state);
    const originals = Object.fromEntries(["_variables.scss", "_colors.scss", "_typography.scss"].map((filename) => [
        filename, fs.readFileSync(path.join(state.target, "assets/styles", filename)),
    ]));
    const write = fs.writeFileSync;
    context.mock.method(fs, "writeFileSync", (file, data, ...rest) => {
        if (typeof file === "number" && String(data).includes("{{ data.label }}")) throw new Error("simulated write failure");
        return write(file, data, ...rest);
    });
    assert.throws(() => state.install(), /simulated write failure/);
    for (const [filename, content] of Object.entries(originals)) {
        assert.deepEqual(fs.readFileSync(path.join(state.target, "assets/styles", filename)), content);
    }
    assert.equal(fs.existsSync(path.join(state.target, "assets/styles/_form-controls.scss")), false);
    assert.equal(fs.existsSync(path.join(state.target, "components")), false);
});

test("installer skips an entire optional component and its dependents on conflicts", (context) => {
    const { target, install } = fixture(context);
    put(target, "components/image/local.txt", "keep");
    const report = install();
    assert.deepEqual(report.skipped.map(({ id }) => id), ["image", "card"]);
    assert.ok(!fs.existsSync(path.join(target, "components/image/image.tpl")));
    assert.ok(!fs.existsSync(path.join(target, "layouts/components/card.tpl")));
    assert.equal(fs.readFileSync(path.join(target, "components/image/local.txt"), "utf8"), "keep");
});

test("installer skips whole components for associated resource collisions", (context) => {
    const { target, install } = fixture(context);
    put(target, "data/pages/components/components/card-wide.json", { label: "Existing" });
    const report = install();
    assert.equal(report.skipped[0].id, "card");
    assert.ok(!fs.existsSync(path.join(target, "components/card")));
    assert.ok(!fs.existsSync(path.join(target, "data/pages/components/components/card.json")));
});

test("installer leaves existing showcase pages and their data alone", (context) => {
    const { target, install } = fixture(context);
    put(target, "pages/components/components.tpl", "Customer page");
    assert.equal(install().previewAvailable, false);
    assert.ok(fs.existsSync(path.join(target, "components/card/card.tpl")));
    assert.ok(!fs.existsSync(path.join(target, "data")));
    assert.equal(fs.readFileSync(path.join(target, "pages/components/components.tpl"), "utf8"), "Customer page");
});

test("installer rejects foundation conflicts, missing dependencies and cycles before writing", (context) => {
    const { target, source, catalog, install } = fixture(context);
    put(target, "assets/styles/starter-kit.scss", "occupied");
    assert.throws(() => install(), /Foundation-Konflikt/);
    fs.unlinkSync(path.join(target, "assets/styles/starter-kit.scss"));
    catalog.components.card.requires = ["unknown"];
    put(source, "starter-kit.json", catalog);
    assert.throws(() => install(), /Unbekannte Komponente/);
    catalog.components.card.requires = ["image"];
    catalog.components.image.requires = ["card"];
    put(source, "starter-kit.json", catalog);
    assert.throws(() => install(), /Zyklische Komponentenabhängigkeit/);
    assert.ok(!fs.existsSync(path.join(target, "components")));
});

test("installer rejects traversal and source or destination symlinks", (context) => {
    const { target, source, catalog, install } = fixture(context);
    catalog.components.card.resources = ["assets/../starter-kit.json"];
    put(source, "starter-kit.json", catalog);
    assert.throws(() => install(), /Unsicherer Installationspfad/);
    catalog.components.card.resources = [];
    put(source, "starter-kit.json", catalog);
    fs.symlinkSync(path.join(target, "assets/styles/base.scss"), path.join(source, "components/card/alias"));
    assert.throws(() => install(), /Unsicherer Installationspfad/);
    fs.unlinkSync(path.join(source, "components/card/alias"));
    fs.symlinkSync(path.join(source, "components"), path.join(target, "components"));
    assert.throws(() => install(), /aus dem Projektverzeichnis|Unsicherer Installationspfad/);
    assert.ok(!fs.existsSync(path.join(target, "assets/styles/starter-kit.scss")));
});

test("installer rolls back only newly created resources after a write failure", (context) => {
    const { target, install } = fixture(context);
    const write = fs.writeFileSync;
    context.mock.method(fs, "writeFileSync", (file, data, ...rest) => {
        if (typeof file === "number" && String(data).includes("{{ data.label }}")) {
            throw new Error("simulated write failure");
        }
        return write(file, data, ...rest);
    });
    assert.throws(() => install(), /simulated write failure/);
    assert.ok(!fs.existsSync(path.join(target, "components")));
    assert.deepEqual(fs.readdirSync(path.join(target, "assets/styles")), ["base.scss"]);
});
