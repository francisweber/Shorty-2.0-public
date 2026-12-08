import { renderProjectColors } from "./showcase.js";
import { defaults, createStore, prune } from "./state.js";
import { analyzeFoundationGrid, renderGridDiagnostics } from "./grid-diagnostics.js";

const frame = document.querySelector("iframe");
const aside = document.querySelector("aside");
const tab = document.querySelector("#tab");
const panel = document.querySelector("#panel");
const pin = document.querySelector("#pin");
const frames = document.querySelector("#frames");
const gridToggle = document.querySelector("#grid-overlay");
const gridDiagnostics = document.querySelector("#grid-diagnostics");
let gridObserver;
let gridMutationObserver;
let observedGridElements = new WeakSet();
let gridUpdateScheduled = false;
const list = document.querySelector("#instances");
const count = document.querySelector("#count");
const store = createStore(document.querySelector('meta[name="shorty-inspector-project"]')?.content, () => window.localStorage);
let state = store.read();
let pinned = state.pinned;
let groups = [];
let master;
let restoring = false;
let previewWindow;
const disclosures = new Map();

function save() {
    if (restoring) return;
    state.hidden = groups.flatMap(({ areas }) => areas).filter(({ id, input }) => id && !input.checked).map(({ id }) => id);
    state = prune(state, new Set(groups.flatMap(({ areas }) => areas).map(({ id }) => id).filter(Boolean)), new Set(disclosures.keys()));
    store.save(state);
}

function applyControls() {
    pinned = state.pinned;
    pin.setAttribute("aria-pressed", String(pinned));
    frames.checked = state.outlines;
    gridToggle.checked = state.grid;
    for (const button of document.querySelectorAll("[data-width]")) {
        button.setAttribute("aria-pressed", String(button.dataset.width === state.width));
    }
    frame.style.width = state.width === "full" ? "100%" : state.width + "px";
    openPanel(pinned);
}

function openPanel(open) {
    panel.hidden = !open;
    tab.setAttribute("aria-expanded", String(open));
}

aside.addEventListener("pointerenter", () => openPanel(true));
aside.addEventListener("pointerleave", () => {
    if (!pinned && !aside.contains(document.activeElement)) openPanel(false);
});
tab.addEventListener("click", () => openPanel(panel.hidden || pinned));
pin.addEventListener("click", () => {
    pinned = !pinned;
    state.pinned = pinned;
    pin.setAttribute("aria-pressed", String(pinned));
    save();
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !pinned && !panel.hidden) {
        openPanel(false);
        tab.focus();
    }
});
for (const button of document.querySelectorAll("[data-width]")) {
    button.addEventListener("click", () => {
        for (const option of document.querySelectorAll("[data-width]")) {
            option.setAttribute("aria-pressed", String(option === button));
        }
        frame.style.width = button.dataset.width === "full" ? "100%" : button.dataset.width + "px";
        state.width = button.dataset.width;
        save();
    });
}

function toggle(parent, name, onChange) {
    const label = document.createElement("label");
    label.className = "row";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = true;
    input.addEventListener("change", () => onChange(input.checked));
    label.append(input, name);
    parent.append(label);
    return input;
}

function summarize(input, areas) {
    const visible = areas.filter(({ input }) => input.checked).length;
    input.checked = visible > 0;
    input.indeterminate = visible > 0 && visible < areas.length;
    return visible;
}

function update() {
    const areas = groups.flatMap(({ areas }) => areas);
    for (const { element, input } of areas) {
        element.style.setProperty("display", input.checked ? "" : "none", "important");
        element.classList.toggle("sg-outline", frames.checked && input.checked);
    }
    for (const group of groups) {
        for (const subgroup of group.subgroups) {
            subgroup.element.style.setProperty("display", summarize(subgroup.input, subgroup.areas) ? "" : "none", "important");
        }
        group.element.style.setProperty("display", summarize(group.input, group.areas) ? "" : "none", "important");
    }
    if (master) count.textContent = summarize(master, areas) + " / " + areas.length + " sichtbar";
    save();
}

function setAreas(areas, visible) {
    for (const { input } of areas) input.checked = visible;
    update();
}

function updateGrid() {
    const preview = frame.contentDocument;
    if (!preview) {
        gridToggle.disabled = true;
        gridDiagnostics.hidden = true;
        return;
    }
    const guide = preview?.querySelector("[data-guide-grid]");
    let overlay = preview?.querySelector("#shorty-grid-overlay");
    const style = guide && frame.contentWindow.getComputedStyle(guide);
    const tracks = style?.gridTemplateColumns.split(/\s+/) ?? [];
    const hasGuideGrid = (style?.display === "grid" || style?.display === "inline-grid")
        && guide.getBoundingClientRect().width > 0;
    const available = hasGuideGrid && tracks.length > 0 && tracks.every((track) => /^\d+(?:\.\d+)?px$/.test(track));
    gridToggle.disabled = !hasGuideGrid;
    gridToggle.title = !hasGuideGrid ? "Dieses Projekt stellt kein Vorschau-Grid bereit."
        : available ? "" : "Das Grid enthält nicht numerisch darstellbare Tracks; die Diagnose bleibt verfügbar.";
    if (!hasGuideGrid || !gridToggle.checked) {
        overlay?.remove();
        renderGridDiagnostics(preview, gridDiagnostics, { supported: false, diagnostics: [] }, false);
        return;
    }
    if (!available) {
        overlay?.remove();
    } else {
        if (!overlay) {
            overlay = preview.createElement("div");
            overlay.id = "shorty-grid-overlay";
            overlay.setAttribute("aria-hidden", "true");
            preview.body.append(overlay);
        }
        while (overlay.children.length > tracks.length) overlay.lastElementChild.remove();
        while (overlay.children.length < tracks.length) overlay.append(preview.createElement("span"));
        const left = guide.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        overlay.style.left = left + "px";
        overlay.style.gridTemplateColumns = tracks.join(" ");
        overlay.style.columnGap = style.columnGap;
    }
    let result;
    try { result = analyzeFoundationGrid(preview, guide); }
    catch (error) {
        result = { supported: true, checked: 0, diagnostics: [{
            severity: "uncertain", element: guide,
            message: `Grid-Diagnose nicht eindeutig prüfbar: ${error.message}`
        }] };
    }
    renderGridDiagnostics(preview, gridDiagnostics, result, true);
    observeFoundationGrids(guide);
}

function observeFoundationGrids(guide) {
    if (!gridObserver || !guide) return;
    const elements = [];
    const queue = guide.matches(".grid, .subgrid") ? [guide] : [];
    while (queue.length) {
        const element = queue.shift();
        elements.push(element);
        for (const child of element.children) if (child.matches(".grid, .subgrid")) queue.push(child);
    }
    for (const element of elements) {
        if (observedGridElements.has(element)) continue;
        observedGridElements.add(element);
        gridObserver.observe(element);
    }
}

function scheduleGridUpdate() {
    if (gridUpdateScheduled || !previewWindow) return;
    gridUpdateScheduled = true;
    previewWindow.requestAnimationFrame(() => {
        gridUpdateScheduled = false;
        updateGrid();
    });
}

function watchGridChanges(preview, guide) {
    gridMutationObserver?.disconnect();
    gridMutationObserver = new preview.defaultView.MutationObserver((records) => {
        const relevant = records.some((record) => {
            const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
            if (target?.closest("#shorty-grid-overlay, #shorty-grid-diagnostic-markers")) return false;
            if (record.type === "attributes" && record.target.matches("link") && record.attributeName === "href") return true;
            if (!guide.contains(target) && target !== guide) return false;
            if (record.type !== "childList") return true;
            const changed = [...record.addedNodes, ...record.removedNodes].filter((node) => node.nodeType === Node.ELEMENT_NODE);
            return changed.length === 0 || changed.some((node) => !node.matches("#shorty-grid-overlay, #shorty-grid-diagnostic-markers"));
        });
        if (relevant) scheduleGridUpdate();
    });
    gridMutationObserver.observe(preview.documentElement, {
        subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ["class", "style", "href", "data-guide-grid"]
    });
}

function placeGroups(preview) {
    for (const template of preview.querySelectorAll("template[data-guide-members]")) {
        const ids = template.dataset.guideMembers.trim().split(/\s+/);
        const members = ids.map((id) => [...preview.querySelectorAll("[data-guide-category]:not([data-guide-core-ui]) > [data-guide-id]")]
            .find((area) => area.dataset.guideId === id)).filter(Boolean);
        if (!members.length) continue;
        const category = members[0].parentElement;
        const group = template.content.firstElementChild?.cloneNode(true);
        const target = group?.querySelector("[data-guide-group-items]");
        if (!group?.hasAttribute("data-guide-group") || !target) continue;

        for (const member of new Set(members)) {
            if (member.parentElement !== category) continue;
            const heading = member.querySelector("h3[data-guide-name]");
            if (heading) {
                const subheading = preview.createElement("h4");
                subheading.setAttribute("data-guide-name", "");
                subheading.textContent = heading.textContent;
                heading.replaceWith(subheading);
            }
            target.append(member);
        }
        category.append(group);
    }
}

function disclosure(parent, name, key) {
    const details = document.createElement("details");
    details.open = !state.collapsed.includes(key);
    disclosures.set(key, details);
    details.addEventListener("toggle", () => {
        if (details.open === !state.collapsed.includes(key)) return;
        state.collapsed = state.collapsed.filter((id) => id !== key);
        if (!details.open) state.collapsed.push(key);
        save();
    });
    const summary = document.createElement("summary");
    summary.textContent = name;
    details.append(summary);
    parent.append(details);
    return details;
}

function controlArea(parent, element) {
    return { element, id: element.dataset.guideId, input: toggle(parent, element.querySelector("[data-guide-name]").textContent, update) };
}

function collect() {
    const preview = frame.contentDocument;
    if (!preview) return;
    if (preview.readyState === "loading") {
        preview.addEventListener("DOMContentLoaded", collect, { once: true });
        return;
    }
    if (!preview.querySelector("#shorty-guide")) return;
    restoring = true;
    gridObserver?.disconnect();
    gridMutationObserver?.disconnect();
    observedGridElements = new WeakSet();
    previewWindow?.removeEventListener("resize", updateGrid);
    previewWindow?.removeEventListener("scroll", updateGrid);
    disclosures.clear();
    renderProjectColors(preview);
    placeGroups(preview);
    const guide = preview.querySelector("[data-guide-grid]");
    if (guide) {
        gridObserver = new ResizeObserver(updateGrid);
        observeFoundationGrids(guide);
        watchGridChanges(preview, guide);
    }
    previewWindow = frame.contentWindow;
    previewWindow.addEventListener("resize", updateGrid);
    previewWindow.addEventListener("scroll", updateGrid, { passive: true });
    updateGrid();
    list.replaceChildren();
    master = toggle(list, "Alle Bereiche", (visible) => setAreas(groups.flatMap(({ areas }) => areas), visible));
    groups = [...preview.querySelectorAll("[data-guide-category]")].filter((element) => {
        const hasAreas = Boolean(element.querySelector("[data-guide-id]:not([hidden])"));
        element.hidden = !hasAreas;
        return hasAreas;
    }).map((element) => {
        const categoryName = element.querySelector("[data-guide-category-name]").textContent;
        const category = disclosure(list, categoryName, JSON.stringify(["category", categoryName]));
        const areas = [];
        const subgroups = [];
        const input = toggle(category, "Kategorie anzeigen", (visible) => setAreas(areas, visible));

        for (const child of element.children) {
            if (child.hasAttribute("data-guide-id") && !child.hidden) {
                areas.push(controlArea(category, child));
            } else if (child.hasAttribute("data-guide-group")) {
                const subgroup = disclosure(category, child.dataset.guideGroup, JSON.stringify(["group", categoryName, child.dataset.guideGroup]));
                const members = [];
                const groupInput = toggle(subgroup, "Gruppe anzeigen", (visible) => setAreas(members, visible));
                for (const member of child.querySelectorAll("[data-guide-group-items] > [data-guide-id]")) {
                    members.push(controlArea(subgroup, member));
                }
                areas.push(...members);
                subgroups.push({ element: child, input: groupInput, areas: members });
            }
        }
        return { element, input, areas, subgroups };
    }).filter(({ areas }) => areas.length);
    const areas = groups.flatMap(({ areas }) => areas);
    master.disabled = !areas.length;
    const empty = preview.querySelector("[data-guide-empty]");
    if (empty) empty.hidden = Boolean(areas.length);
    const occurrences = new Map();
    for (const { id } of areas) occurrences.set(id, (occurrences.get(id) || 0) + 1);
    for (const area of areas) {
        // A duplicate/custom missing ID has no stable independent identity.
        if (!area.id || occurrences.get(area.id) !== 1) area.id = null;
        area.input.checked = !area.id || !state.hidden.includes(area.id);
    }
    applyControls();
    update();
    updateGrid();
    restoring = false;
    save();
    frame.removeAttribute("data-restoring");
}
frames.addEventListener("change", () => { state.outlines = frames.checked; update(); });
gridToggle.addEventListener("change", () => { state.grid = gridToggle.checked; updateGrid(); save(); });
document.querySelector("#reset").addEventListener("click", () => {
    restoring = true;
    state = defaults();
    for (const { areas } of groups) for (const { input } of areas) input.checked = true;
    for (const details of disclosures.values()) details.open = true;
    applyControls();
    update();
    updateGrid();
    restoring = false;
    store.clear();
    tab.focus();
});
frame.addEventListener("load", collect);
applyControls();
collect();
