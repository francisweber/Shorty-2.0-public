const { createInterface } = require("node:readline/promises");

async function withStarterKitReadline(callback, { input = process.stdin, output = process.stdout, create = createInterface } = {}) {
    const terminal = create({ input, output });
    try {
        return await callback(terminal);
    } finally {
        terminal.close();
    }
}

async function confirmStarterKitInstall(terminal, apply, write = console.log) {
    if (terminal && (await terminal.question("Installation ausführen? [j/N] ")).trim().toLowerCase() !== "j") {
        write("Installation abgebrochen.");
        return false;
    }
    await apply();
    return true;
}

module.exports = { withStarterKitReadline, confirmStarterKitInstall };
