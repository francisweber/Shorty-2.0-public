const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function status(file) {
    return fs.lstatSync(file, { throwIfNoEntry: false });
}

function safePath(root, relative) {
    const parts = relative.split(path.sep === "\\" ? /[\\/]/ : "/");
    if (path.isAbsolute(relative) || parts.some((part) => !part || part === "." || part === ".."
        || /[\\:\x00-\x1f]/.test(part) || part.endsWith(".") || part.endsWith(" ")
        || [".git", ".agents", ".codex", ".aws", "node_modules"].includes(part.toLowerCase()))) {
        throw new Error(`Unsicherer Installationspfad: ${relative}`);
    }
    let current = root;
    for (const [index, part] of parts.entries()) {
        current = path.join(current, part);
        const entry = status(current);
        if (entry?.isSymbolicLink() || (entry && index < parts.length - 1 && !entry.isDirectory())) {
            throw new Error(`Unsicherer Installationspfad: ${current}`);
        }
    }
    return current;
}

function createFileTransaction(root) {
    const created = [];
    function ensureDirectory(directory) {
        if (directory === root) return;
        safePath(root, path.relative(root, directory));
        const current = status(directory);
        if (current?.isDirectory()) return;
        if (current) throw new Error(`Installationsziel ist kein Verzeichnis: ${directory}`);
        ensureDirectory(path.dirname(directory));
        fs.mkdirSync(directory);
        created.push({ file: directory, directory: true, stat: fs.lstatSync(directory) });
    }
    function writeFile(target, data) {
        safePath(root, path.relative(root, target));
        ensureDirectory(path.dirname(target));
        const fd = fs.openSync(target, "wx");
        try {
            created.push({ file: target, stat: fs.fstatSync(fd) });
            fs.writeFileSync(fd, data);
        } finally {
            fs.closeSync(fd);
        }
    }
    function replaceFile(target, data, expected) {
        safePath(root, path.relative(root, target));
        const before = status(target);
        if (!before?.isFile() || !fs.readFileSync(target).equals(expected)) {
            throw new Error(`Installationsziel wurde seit der Planung verändert: ${target}`);
        }

        const original = Buffer.from(expected);
        const temporary = path.join(path.dirname(target), `.shorty-${process.pid}-${crypto.randomBytes(8).toString("hex")}`);
        let descriptor;
        try {
            descriptor = fs.openSync(temporary, "wx", before.mode & 0o777);
            fs.writeFileSync(descriptor, data);
            fs.closeSync(descriptor);
            descriptor = undefined;
            fs.chmodSync(temporary, before.mode & 0o777);

            safePath(root, path.relative(root, target));
            const current = status(target);
            if (!current?.isFile() || current.dev !== before.dev || current.ino !== before.ino
                || !fs.readFileSync(target).equals(expected)) {
                throw new Error(`Installationsziel wurde seit der Planung verändert: ${target}`);
            }
            const replacementStat = fs.lstatSync(temporary);
            fs.renameSync(temporary, target);
            created.push({
                file: target,
                stat: replacementStat,
                replaced: true,
                original,
                mode: before.mode & 0o777,
            });
        } catch (error) {
            if (descriptor !== undefined) fs.closeSync(descriptor);
            fs.rmSync(temporary, { force: true });
            throw error;
        }
    }
    function createDirectory(directory) {
        safePath(root, path.relative(root, directory));
        ensureDirectory(path.dirname(directory));
        fs.mkdirSync(directory);
        created.push({ file: directory, directory: true, stat: fs.lstatSync(directory) });
    }
    function rollback() {
        const errors = [];
        for (const entry of created.reverse()) {
            try {
                safePath(root, path.relative(root, entry.file));
                const current = status(entry.file);
                if (!current || current.ino !== entry.stat.ino || current.dev !== entry.stat.dev) continue;
                if (entry.replaced) {
                    const temporary = path.join(path.dirname(entry.file), `.shorty-rollback-${process.pid}-${crypto.randomBytes(8).toString("hex")}`);
                    try {
                        fs.writeFileSync(temporary, entry.original, { flag: "wx", mode: entry.mode });
                        fs.chmodSync(temporary, entry.mode);
                        fs.renameSync(temporary, entry.file);
                    } catch (error) {
                        fs.rmSync(temporary, { force: true });
                        throw error;
                    }
                } else if (entry.directory) fs.rmdirSync(entry.file);
                else fs.unlinkSync(entry.file);
            } catch (error) {
                errors.push(error.message);
            }
        }
        return errors;
    }
    return { ensureDirectory, writeFile, replaceFile, createDirectory, rollback };
}

module.exports = { createFileTransaction, safePath, status };
