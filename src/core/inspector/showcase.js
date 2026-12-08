const colorOrder = ["primary", "primary-hover", "on-primary", "secondary", "secondary-hover",
    "text", "surface", "focus", "disabled", "on-disabled"].map((name) => "--color-" + name);

export function renderProjectColors(preview) {
    const area = preview.querySelector("[data-guide-colors]");
    if (!area) return;
    const styles = preview.defaultView.getComputedStyle(preview.documentElement);
    const tokens = [...styles].filter((name) => name.startsWith("--")).map((name) => [
        name, styles.getPropertyValue(name).trim(),
    ]).filter(([, value]) => value && preview.defaultView.CSS.supports("color", value)
        && !/^(?:inherit|initial|unset|revert(?:-layer)?|currentcolor)$/i.test(value));
    const values = new Map(tokens);
    const ordered = [...new Set([...colorOrder, ...[...values.keys()].sort()])].filter((name) => values.has(name));
    area.hidden = !ordered.length;
    const examples = ordered.map((name) => {
        const value = values.get(name);
        const item = preview.createElement("div");
        item.className = "col-6 md-3";
        const swatch = preview.createElement("span");
        swatch.className = "sg-swatch";
        swatch.style.backgroundColor = value;
        const label = preview.createElement("code");
        label.textContent = name;
        const text = preview.createElement("small");
        text.textContent = value;
        item.append(swatch, label, text);
        return item;
    });
    area.querySelector("[data-guide-swatches]").replaceChildren(...examples);
}
