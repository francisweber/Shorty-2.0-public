const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function parseStarterKitOptions(args) {
    if (args[0] === "foundation") {
        if (args.length !== 1) throw new Error("Verwendung: install foundation");
        return { target: "foundation" };
    }
    if (args[0] !== "starter-kit") throw new Error("Verwendung: install starter-kit --source <verzeichnis> [--all | --components <ids>]");
    let source;
    let components;
    let all = false;
    let dryRun = false;
    for (let index = 1; index < args.length; index += 1) {
        const option = args[index];
        if (option === "--all" && !all && !components) {
            all = true;
        } else if (option === "--dry-run" && !dryRun) {
            dryRun = true;
        } else if (option === "--source" && !source && args[index + 1] && !args[index + 1].startsWith("--")) {
            source = args[++index];
        } else if (option === "--components" && !components && !all && args[index + 1]) {
            components = args[++index].split(",").map((id) => id.trim());
            if (!components.every((id) => ID.test(id))) throw new Error("Ungültige Komponentenliste.");
            components = [...new Set(components)];
        } else {
            throw new Error(`Ungültige oder widersprüchliche Installationsoption: ${option}`);
        }
    }
    if (!source) throw new Error("--source <verzeichnis> ist erforderlich.");
    return { target: "starter-kit", source, components, all, dryRun };
}

module.exports = { parseStarterKitOptions };
