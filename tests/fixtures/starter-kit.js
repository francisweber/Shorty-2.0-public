const fs = require("node:fs");
const path = require("node:path");

function put(root, relative, contents) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof contents === "string" ? contents : JSON.stringify(contents, null, 2));
}

function createStarterKit(root) {
    const styles = ["starter-kit.scss", "_variables.scss", "_reset.scss", "_typography.scss", "_grid.scss"];
    const foundation = { components: ["button", "icon"], files: styles.map((name) => "assets/styles/" + name) };
    const components = { button: {}, icon: {}, image: { requires: ["icon"] },
        card: { requires: ["image", "button"], resources: [
            "data/pages/components/components/card.json", "data/pages/components/components/card-wide.json",
            "layouts/components/card.tpl", "assets/preview/card.svg",
        ] }, badge: {} };
    for (const id of Object.keys(components)) {
        const base = "components/" + id + "/" + id;
        put(root, base + ".json", {
            metadataVersion: 1, name: id, description: id, category: "kit",
            dataSchema: { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
                properties: { label: { type: "string" } }, required: ["label"] },
        });
        put(root, base + ".tpl", "<span>{{ data.label }}</span>");
        put(root, base + ".scss", "." + id + " { color: red; }");
    }
    for (const file of foundation.files) put(root, file, "/* foundation */\n");
    put(root, "assets/styles/starter-kit.scss", '@use "variables"; @use "reset"; @use "typography"; @use "grid"; body { margin: 0; }');
    put(root, "components/card/assets/card.svg", "<svg/>");
    put(root, "data/pages/components/components/card.json", { label: "Starter Card" });
    put(root, "data/pages/components/components/card-wide.json", { label: "Wide Starter Card" });
    put(root, "layouts/components/card.tpl", "{{ component('card', 'card') }}{{ component('card', 'card-wide') }}");
    put(root, "assets/preview/card.svg", "<svg/>");
    const catalog = { foundation, components };
    put(root, "starter-kit.json", catalog);
    return catalog;
}

module.exports = { createStarterKit, put };
