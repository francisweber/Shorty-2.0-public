const fs = require("node:fs");
const path = require("node:path");
const { readGridFoundationFiles } = require("./starter-template");
const { createFileTransaction, safePath, status } = require("./file-installation");

function installFoundation(project) {
    const sourceFiles = readGridFoundationFiles();
    const stylesRelative = path.join(project.paths.assets.relative, "styles");
    const plan = Object.entries(sourceFiles).map(([relative, content]) => {
        const filename = path.basename(relative);
        const target = safePath(project.root, path.join(stylesRelative, filename));
        const current = status(target);
        if (!current) return { target, content, filename, action: "install" };
        if (current.isFile() && fs.readFileSync(target).equals(Buffer.from(content, "utf8"))) {
            return { target, content, filename, action: "skip" };
        }
        return { target, content, filename, action: "conflict" };
    });

    const conflicts = plan.filter(({ action }) => action === "conflict");
    if (conflicts.length) {
        throw new Error(`Foundation-Konflikte; keine Dateien wurden geschrieben:\n${conflicts.map(({ target }) => `  - ${path.relative(project.root, target)}`).join("\n")}`);
    }

    const transaction = createFileTransaction(project.root);
    try {
        for (const item of plan.filter(({ action }) => action === "install")) {
            transaction.writeFile(item.target, Buffer.from(item.content, "utf8"));
        }
    } catch (error) {
        const rollbackErrors = transaction.rollback();
        throw new Error(`Foundation-Installation fehlgeschlagen: ${error.message}${rollbackErrors.length ? `; Rücknahme unvollständig: ${rollbackErrors.join("; ")}` : ""}`);
    }
    return {
        installed: plan.filter(({ action }) => action === "install").map(({ filename }) => filename),
        skipped: plan.filter(({ action }) => action === "skip").map(({ filename }) => filename)
    };
}

module.exports = { installFoundation };
