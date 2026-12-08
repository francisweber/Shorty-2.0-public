const fs = require("node:fs");
const path = require("node:path");
const { inspectComponent, isValidComponentName } = require("../component/component-validator");
const { createFileTransaction, safePath, status } = require("./file-installation");
const { readGridFoundationFiles } = require("./starter-template");

const DESIGN_VALUE_TARGETS = new Set([
    "assets/styles/_variables.scss",
    "assets/styles/_colors.scss",
    "assets/styles/_typography.scss",
]);

function readStarterKit(source) {
    const root = fs.realpathSync(source);
    if (!fs.statSync(root).isDirectory()) throw new Error("Die Starter-Kit-Quelle ist kein Verzeichnis.");
    const file = safePath(root, "starter-kit.json");
    if (!status(file)?.isFile()) throw new Error("starter-kit.json fehlt oder ist keine reguläre Datei.");
    const { foundation, components } = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!foundation || !Array.isArray(foundation.components) || !Array.isArray(foundation.files)
        || (foundation.designValues !== undefined && !Array.isArray(foundation.designValues))
        || !components || typeof components !== "object" || Array.isArray(components)) {
        throw new Error("Ungültiger Installationskatalog oder unvollständige Foundation.");
    }
    for (const entry of foundation.designValues ?? []) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)
            || Object.keys(entry).some((key) => key !== "source" && key !== "target")
            || typeof entry.source !== "string" || !entry.source.startsWith("assets/styles/")
            || typeof entry.target !== "string" || !DESIGN_VALUE_TARGETS.has(entry.target)) {
            throw new Error("Ungültiger Eintrag für Foundation-Designwerte.");
        }
    }
    for (const [id, entry] of Object.entries(components)) {
        if (!isValidComponentName(id) || !entry || typeof entry !== "object" || Array.isArray(entry)
            || Object.keys(entry).some((key) => key !== "requires" && key !== "resources")
            || (entry.requires !== undefined && !Array.isArray(entry.requires))
            || (entry.resources !== undefined && !Array.isArray(entry.resources))) {
            throw new Error(`Ungültiger Katalogeintrag: ${id}`);
        }
    }
    return { root, foundation, components };
}

function resolveSelection(components, roots) {
    const active = new Set();
    const ordered = new Set();
    function visit(id) {
        if (typeof id !== "string" || !Object.hasOwn(components, id)) {
            throw new Error(`Unbekannte Komponente: ${id}`);
        }
        if (active.has(id)) throw new Error(`Zyklische Komponentenabhängigkeit: ${[...active, id].join(" → ")}`);
        if (ordered.has(id)) return;
        active.add(id);
        for (const dependency of components[id].requires ?? []) visit(dependency);
        active.delete(id);
        ordered.add(id);
    }
    for (const id of roots) visit(id);
    return ordered;
}

function componentTree(root, relative) {
    const directory = safePath(root, relative);
    if (!status(directory)?.isDirectory()) throw new Error(`Komponentenverzeichnis fehlt: ${relative}`);
    const entries = [];
    for (const name of fs.readdirSync(directory).sort()) {
        const child = `${relative}/${name}`;
        const entry = status(safePath(root, child));
        if (entry?.isDirectory()) entries.push(...componentTree(root, child));
        else if (entry?.isFile()) entries.push(child);
        else throw new Error(`Keine reguläre Quelldatei: ${child}`);
    }
    return entries;
}

function installStarterKit(project, kit, { all, components: requested = [], dryRun = false }) {
    const { root, foundation, components } = kit;
    if (root === project.root || root.startsWith(project.root + path.sep) || project.root.startsWith(root + path.sep)) {
        throw new Error("Quelle und Ziel müssen getrennte Verzeichnisse sein.");
    }
    const selected = all ? Object.keys(components) : requested;
    const ids = resolveSelection(components, selected);
    const previewAvailable = !status(safePath(project.root,
        path.join(project.paths.pages.relative, "components").split(path.sep).join("/")));
    const destinations = new Set();

    function filePlan(relative, foundationFile = false) {
        if (typeof relative !== "string") throw new Error("Ressourcenpfade müssen Strings sein.");
        if (relative.includes("\\")) throw new Error(`Unsicherer Installationspfad: ${relative}`);
        const source = safePath(root, relative);
        if (!status(source)?.isFile()) throw new Error(`Keine reguläre Quelldatei: ${relative}`);
        const [key, ...suffix] = relative.split("/");
        const preview = /^data\/pages\/components\/components\/[^/]+\.json$|^layouts\/components\/[^/]+\.tpl$/.test(relative)
            || relative.startsWith("assets/preview/");
        if ((foundationFile && !relative.startsWith("assets/styles/"))
            || (!foundationFile && !["assets", "components"].includes(key) && !preview) || !suffix.length) {
            throw new Error(`Ressource liegt außerhalb der Installationsstruktur: ${relative}`);
        }
        if (!previewAvailable && preview) return null;
        const target = safePath(project.root, path.join(project.paths[key].relative, ...suffix).split(path.sep).join("/"));
        if ([...destinations].some((other) => target === other || target.startsWith(other + path.sep) || other.startsWith(target + path.sep))) throw new Error(`Mehrfach zugeordnetes Installationsziel: ${target}`);
        destinations.add(target);
        return { source, target };
    }

    function identical({ source, target }) {
        return status(target)?.isFile() && fs.readFileSync(source).equals(fs.readFileSync(target));
    }

    function reserveTarget(target) {
        if ([...destinations].some((other) => target === other || target.startsWith(other + path.sep) || other.startsWith(target + path.sep))) {
            throw new Error(`Mehrfach zugeordnetes Installationsziel: ${target}`);
        }
        destinations.add(target);
    }

    const foundationFiles = foundation.files.map((file) => filePlan(file, true)).filter((file) => {
        if (!status(file.target)) return true;
        if (!identical(file)) throw new Error(`Foundation-Konflikt: ${file.target}`);
        return false;
    });
    const designValues = [];
    const designValuePlan = [];
    const designValueConflicts = [];
    const missingDesignPrerequisites = [];
    if ((foundation.designValues ?? []).length) {
        const coreFoundation = readGridFoundationFiles();
        const prerequisitePaths = ["assets/styles/base.scss", "assets/styles/_grid.scss", "assets/styles/_reset.scss"]
            .map((relative) => safePath(project.root, path.join(project.paths.assets.relative, ...relative.split("/").slice(1))));
        for (const prerequisite of prerequisitePaths) {
            if (!status(prerequisite)?.isFile()) missingDesignPrerequisites.push(path.relative(project.root, prerequisite));
        }
        const blocked = missingDesignPrerequisites.length > 0;
        for (const { source: sourceRelative, target: targetRelative } of foundation.designValues) {
            const source = safePath(root, sourceRelative);
            if (!status(source)?.isFile()) throw new Error(`Quelle der Foundation-Designwerte fehlt oder ist keine Datei: ${sourceRelative}`);
            const target = safePath(project.root, path.join(project.paths.assets.relative, ...targetRelative.split("/").slice(1)));
            reserveTarget(target);
            const sourceBytes = fs.readFileSync(source);
            const coreBytes = Buffer.from(coreFoundation[targetRelative]);
            const variableTarget = targetRelative === "assets/styles/_variables.scss";
            if (variableTarget && /\$grid(?:[-_a-zA-Z0-9]*)?\s*:/.test(sourceBytes.toString("utf8"))) {
                throw new Error(`Foundation-Designwerte dürfen keine Grid-Konfiguration enthalten: ${sourceRelative}`);
            }
            const suffix = variableTarget
                ? Buffer.concat([Buffer.from(coreBytes.length && coreBytes.at(-1) !== 10 ? "\n\n" : "\n"), Buffer.from("// Starter-Kit general design values\n"), sourceBytes])
                : sourceBytes;
            const initialized = variableTarget ? Buffer.concat([coreBytes, suffix]) : sourceBytes;
            const current = status(target);
            const currentBytes = current?.isFile() ? fs.readFileSync(target) : null;
            let action;
            let reason;
            if (currentBytes?.equals(initialized)) {
                action = "identical";
            } else if (currentBytes && !currentBytes.equals(coreBytes)) {
                action = "conflict";
                reason = "Datei wurde individuell bearbeitet und bleibt unverändert";
                designValueConflicts.push({ target: targetRelative, reason });
            } else if (blocked) {
                action = "blocked";
                reason = `Voraussetzungen fehlen: ${missingDesignPrerequisites.join(", ")}`;
            } else if (!current) {
                action = "add";
                designValuePlan.push({ source, target, content: initialized, action });
            } else if (currentBytes) {
                action = "initialize";
                designValuePlan.push({ source, target, content: initialized, expected: coreBytes, action });
            } else {
                action = "conflict";
                reason = "Ziel ist keine reguläre Datei und bleibt unverändert";
                designValueConflicts.push({ target: targetRelative, reason });
            }
            designValues.push({ target: targetRelative, action, ...(reason ? { reason } : {}) });
        }
    }
    const report = { foundationFiles: foundationFiles.length, installed: [], skipped: [],
        selected: [...selected], dependencies: [...ids].filter((id) => !selected.includes(id)), files: [],
        previewAvailable, designValues, designValueConflicts, missingDesignPrerequisites };
    const accepted = new Set();
    const plans = [];
    for (const id of ids) {
        const base = `components/${id}`;
        const tree = componentTree(root, base);
        const inspection = inspectComponent(id, { paths: { components: { absolute: path.join(root, "components") } } });
        if (inspection.status !== "valid") throw new Error(`Ungültige Quellkomponente ${id}: ${inspection.errors.join("; ")}`);
        const directory = safePath(project.root, path.join(project.paths.components.relative, id).split(path.sep).join("/"));
        const resources = (components[id].resources ?? []).map((file) => {
            if (typeof file === "string" && file.startsWith("components/")) {
                throw new Error(`Komponentenverzeichnisse gehören ausschließlich ihrer eigenen Komponente: ${file}`);
            }
            return filePlan(file);
        }).filter(Boolean);
        const dependency = (components[id].requires ?? []).find((required) => !accepted.has(required));
        const exists = status(directory);
        const files = exists && !exists.isDirectory() ? [] : tree.map((file) => filePlan(file));
        const conflict = resources.find(({ target }) => status(target));
        if (dependency || exists || conflict) {
            const compatible = !dependency && exists?.isDirectory()
                && componentTree(project.paths.components.absolute, id).length === tree.length
                && files.every(identical)
                && resources.every(identical);
            const reason = dependency ? `Abhängigkeit '${dependency}' nicht verfügbar`
                : compatible ? "identische Ressourcen bereits vorhanden" : `Zielkonflikt: ${exists ? directory : conflict.target}`;
            if (compatible) accepted.add(id);
            report.skipped.push({ id, reason });
            continue;
        }
        plans.push({ id, directory, files: [...files, ...resources] });
        accepted.add(id);
    }

    report.files = [...foundationFiles, ...designValuePlan.filter((file) => file.action === "add" || file.action === "initialize"),
        ...plans.flatMap((plan) => plan.files)].map(({ target }) => path.relative(project.root, target));
    report.installed = plans.map(({ id }) => id);
    if (dryRun) return report;

    const transaction = createFileTransaction(project.root);
    const copy = ({ source, target }) => {
        transaction.writeFile(target, fs.readFileSync(source));
    };
    try {
        for (const file of foundationFiles) copy(file);
        for (const file of designValuePlan) {
            if (file.action === "add") transaction.writeFile(file.target, file.content);
            else transaction.replaceFile(file.target, file.content, file.expected);
        }
        for (const plan of plans) {
            transaction.createDirectory(plan.directory);
            for (const file of plan.files) copy(file);
        }
    } catch (error) {
        const cleanup = transaction.rollback();
        throw new Error(`Installation fehlgeschlagen: ${error.message}${cleanup.length ? "; Rücknahme unvollständig: " + cleanup.join("; ") : ""}`);
    }
    return report;
}

module.exports = { readStarterKit, installStarterKit };
