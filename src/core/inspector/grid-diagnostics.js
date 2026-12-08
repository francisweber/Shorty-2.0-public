const placementClass = /^(?:col-\d+|start-(?:auto|\d+)|full|[a-z][a-z0-9-]*-(?:\d+|full|start-(?:auto|\d+)))$/;
const pixels = /^-?(?:\d+(?:\.\d+)?|\.\d+)px$/;
const epsilon = 1.25;
const foundationTracks = /^repeat\(\s*(\d+)\s*,\s*minmax\(\s*0(?:px)?\s*,\s*1fr\s*\)\s*\)$/;

function configuredColumnCount(value) {
    const match = value.match(foundationTracks);
    return match ? Number(match[1]) : null;
}

function splitTrackValues(template) {
    if (template.includes("[") || template.includes("]")) return null;
    const values = [];
    let depth = 0;
    let token = "";
    for (const character of template) {
        if (character === "(") depth += 1;
        if (character === ")") depth -= 1;
        if (depth < 0) return null;
        if (/\s/.test(character) && depth === 0) {
            if (token) values.push(token);
            token = "";
        } else token += character;
    }
    if (depth !== 0) return null;
    if (token) values.push(token);
    return values.length ? values : null;
}

function rulesFor(sheet, view, result) {
    let rules;
    try { rules = sheet.cssRules; }
    catch { result.inaccessible = true; return; }
    const visit = (list, active = true) => {
        for (const rule of list) {
            let applies = active;
            if (rule.media?.mediaText && view.matchMedia && !view.matchMedia(rule.media.mediaText).matches) applies = false;
            if (rule.conditionText?.startsWith("supports") && view.CSS?.supports) {
                const condition = rule.conditionText.replace(/^supports\s*/i, "");
                if (!view.CSS.supports(condition)) applies = false;
            }
            if (rule.cssRules && !rule.style) { visit(rule.cssRules, applies); continue; }
            if (!rule.style || !rule.selectorText) continue;
            result.rules.push({ rule, active: applies });
            const selector = rule.selectorText.trim();
            if (selector === ".grid" && rule.style.gridTemplateColumns) {
                const columns = configuredColumnCount(rule.style.gridTemplateColumns);
                if (columns) result.columnCounts.add(columns);
            }
            if (/^\.[a-z][a-z0-9-]*$/i.test(selector)
                && (rule.style.gridColumn || rule.style.gridColumnStart || rule.style.gridColumnEnd
                    || rule.style.getPropertyValue("--shorty-grid-start"))) {
                result.placementClasses.add(selector.slice(1));
            }
        }
    };
    visit(rules);
}

function cssFacts(preview, view) {
    const result = { rules: [], columnCounts: new Set(), placementClasses: new Set(), inaccessible: false };
    for (const sheet of preview.styleSheets) rulesFor(sheet, view, result);
    return result;
}

function getGridTrackData(element, style, facts, view) {
    const template = style.gridTemplateColumns.trim();
    if (template.startsWith("subgrid")) {
        const lineCount = (template.match(/\[[^\]]*\]/g) || []).length;
        return lineCount > 1 ? { kind: "subgrid", columns: lineCount - 1 } : { kind: "unknown" };
    }
    const countRules = [...facts.columnCounts];
    if (countRules.length !== 1) return { kind: "unknown", reason: `Die Foundation-Spaltenzahl ist aus den geladenen CSS-Regeln nicht eindeutig (${countRules.join(", ") || "keine repeat-Regel"}).` };
    const columns = countRules[0];
    if (facts.inaccessible) return { kind: "unknown", reason: "Mindestens ein Stylesheet ist für CSSOM nicht lesbar." };
    if (element.style?.gridTemplateColumns) return { kind: "unknown", reason: "Eine Inline-CSS-Regel verändert die Spaltendefinition dieses Grids." };
    for (const { rule, active } of facts.rules) {
        if (!active || !rule.style?.gridTemplateColumns) continue;
        let matches = false;
        try { matches = element.matches(rule.selectorText); } catch { /* Invalid project selector: ignore. */ }
        if (!matches) continue;
        const declared = rule.style.gridTemplateColumns;
        if (rule.selectorText.trim() !== ".grid" || configuredColumnCount(declared) !== columns) {
            return { kind: "unknown", reason: "Eine weitere aktive CSS-Regel verändert die Spaltendefinition dieses Grids." };
        }
    }
    const values = splitTrackValues(template);
    if (!values) return { kind: "unknown", reason: "Die berechnete Trackliste enthält nicht unterstützte CSSOM-Syntax." };
    if (values.length < columns) return { kind: "unknown", reason: "Die berechneten Grid-Tracks stimmen nicht mit der Foundation-Regel überein." };
    const sizes = values.map((value) => pixels.test(value) ? Number.parseFloat(value) : null);
    const gap = pixels.test(style.columnGap) ? Number.parseFloat(style.columnGap) : null;
    const rect = element.getBoundingClientRect();
    const left = rect.left + Number.parseFloat(style.borderLeftWidth || 0) + Number.parseFloat(style.paddingLeft || 0);
    let transformed = false;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const ancestorStyle = view.getComputedStyle(ancestor);
        if (ancestorStyle.transform !== "none" || ancestorStyle.perspective !== "none") { transformed = true; break; }
    }
    const usable = sizes.every((size) => size !== null) && gap !== null && !transformed
        && style.direction === "ltr" && style.writingMode === "horizontal-tb"
        && style.transform === "none" && style.position !== "absolute" && style.position !== "fixed";
    let lineStarts = null;
    let trackEnds = null;
    if (usable) {
        lineStarts = [];
        trackEnds = [];
        let cursor = left;
        for (const size of sizes.slice(0, columns)) {
            lineStarts.push(cursor);
            trackEnds.push(cursor + size);
            cursor += size + gap;
        }
    }
    return { kind: "grid", columns, actualColumns: values.length, sizes, lineStarts, trackEnds, gap };
}

function matchLine(value, lines) {
    if (!lines) return null;
    const matches = [];
    for (let index = 0; index < lines.length; index += 1) {
        if (Math.abs(value - lines[index]) <= epsilon) matches.push(index + 1);
    }
    return matches.length === 1 ? matches[0] : null;
}

function resolvePlacement(element, container, context, style) {
    let start = /^\d+$/.test(style.gridColumnStart) ? Number(style.gridColumnStart) : null;
    let span = null;
    const spanMatch = style.gridColumnEnd.match(/^span\s+(\d+)$/);
    if (spanMatch) span = Number(spanMatch[1]);
    else if (style.gridColumnEnd === "-1" && style.gridColumnStart === "1") {
        start = 1;
        span = context.columns;
    } else if (/^\d+$/.test(style.gridColumnEnd) && start !== null) {
        span = Number(style.gridColumnEnd) - start;
    }
    if (start !== null && span !== null) return { start, span, source: "cssom" };
    if (style.gridColumnStart !== "auto" || !context.lineStarts || !context.trackEnds) return null;
    const computed = container.ownerDocument.defaultView.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const alignment = computed.justifySelf === "auto"
        ? container.ownerDocument.defaultView.getComputedStyle(container).justifyItems : computed.justifySelf;
    if (computed.display === "none" || rect.width <= 0 || computed.position !== "static"
        || computed.transform !== "none" || alignment !== "normal" && alignment !== "stretch"
        || Number.parseFloat(computed.marginLeft) !== 0 || Number.parseFloat(computed.marginRight) !== 0) return null;
    start = matchLine(rect.left, context.lineStarts);
    if (start === null) return null;
    if (span === null) {
        const endLine = matchLine(rect.right, context.trackEnds);
        if (endLine === null || endLine < start) return null;
        span = endLine - start + 1;
    } else if (Math.abs(rect.right - context.trackEnds[start + span - 2]) > epsilon) return null;
    return { start, span, source: "geometry" };
}

function placementDescription(placement) {
    return placement ? `Start ${placement.start}, Span ${placement.span}` : "Start/Span nicht eindeutig";
}

function issue(diagnostics, severity, element, message) {
    diagnostics.push({ severity, element, message });
}

function foundationPlacementClasses(element, facts) {
    return [...element.classList].filter((name) => placementClass.test(name) && facts.placementClasses.has(name));
}

function inspectContainer(element, parentContext, facts, view, diagnostics, checked) {
    const style = view.getComputedStyle(element);
    if ((style.display !== "grid" && style.display !== "inline-grid") || !element.getClientRects().length) return null;
    let context = getGridTrackData(element, style, facts, view);
    const isSubgrid = context.kind === "subgrid";
    if (context.kind === "unknown" || (isSubgrid && !parentContext)) {
        issue(diagnostics, "uncertain", element, `${element.classList.contains("subgrid") ? "Subgrid" : "Grid"}: ${context.reason || "Das lokale Subgrid-Elterngrid ist nicht ermittelbar."}`);
        return null;
    }
    if (isSubgrid) {
        const ownPlacement = resolvePlacement(element, element.parentElement, parentContext, style);
        if (!ownPlacement) {
            issue(diagnostics, "uncertain", element, "Subgrid-Grenzen lassen sich aus der Elterngeometrie nicht eindeutig ableiten.");
            return null;
        }
        if (ownPlacement.start < 1 || ownPlacement.span < 1 || ownPlacement.start + ownPlacement.span - 1 > parentContext.columns) {
            issue(diagnostics, "error", element, `Subgrid: ${placementDescription(ownPlacement)} überschreitet das Elterngrid mit ${parentContext.columns} lokalen Spalten.`);
            return null;
        }
        const expectedColumns = ownPlacement.span;
        if (context.columns !== expectedColumns) {
            issue(diagnostics, "uncertain", element, `CSSOM meldet ${context.columns} lokale Spalten, die Elternplatzierung umfasst ${expectedColumns}.`);
            return null;
        }
        context = {
            ...context,
            lineStarts: parentContext.lineStarts?.slice(ownPlacement.start - 1, ownPlacement.start - 1 + expectedColumns) || null,
            trackEnds: parentContext.trackEnds?.slice(ownPlacement.start - 1, ownPlacement.start - 1 + expectedColumns) || null
        };
        if (!context.lineStarts || context.lineStarts.length !== expectedColumns) {
            issue(diagnostics, "uncertain", element, "Die geerbten Subgrid-Linien sind geometrisch nicht eindeutig verfügbar.");
            return null;
        }
    }
    if (context.kind === "grid" && context.actualColumns > context.columns) {
        issue(diagnostics, "error", element, `Grid: ${context.columns} explizite Spalten, ${context.actualColumns - context.columns} zusätzliche implizite Spalte(n).`);
    }
    for (const child of element.children) {
        const classes = foundationPlacementClasses(child, facts);
        if (!classes.length) continue;
        const childStyle = view.getComputedStyle(child);
        const placement = resolvePlacement(child, element, context, childStyle);
        if (!placement) {
            issue(diagnostics, "uncertain", child, `${classes.join(" ")}: wirksame Platzierung ist nicht eindeutig prüfbar (${childStyle.gridColumnStart} / ${childStyle.gridColumnEnd}).`);
            continue;
        }
        checked.count += 1;
        if (placement.start < 1 || placement.span < 1 || placement.start + placement.span - 1 > context.columns) {
            issue(diagnostics, "error", child, `${classes.join(" ")}: ${placementDescription(placement)} überschreitet das lokale Raster mit ${context.columns} Spalten.`);
        }
    }
    return context;
}

export function analyzeFoundationGrid(preview, guide) {
    const view = preview.defaultView;
    const facts = cssFacts(preview, view);
    const diagnostics = [];
    const checked = { count: 0 };
    const candidates = [];
    const queue = guide.matches(".grid, .subgrid") ? [guide] : [];
    while (queue.length) {
        const element = queue.shift();
        candidates.push(element);
        for (const child of element.children) if (child.matches(".grid, .subgrid")) queue.push(child);
    }
    const contexts = new Map();
    for (const element of candidates) {
        if (!element.matches(".grid, .subgrid")) continue;
        const parentContext = contexts.get(element.parentElement);
        const context = inspectContainer(element, parentContext, facts, view, diagnostics, checked);
        if (context) contexts.set(element, context);
    }
    return { supported: candidates.length > 0, checked: checked.count, diagnostics };
}

export function renderGridDiagnostics(preview, output, result, enabled) {
    output.replaceChildren();
    output.hidden = !enabled;
    let overlay = preview.querySelector("#shorty-grid-diagnostic-markers");
    if (!enabled) { overlay?.remove(); return; }
    if (!overlay) {
        overlay = preview.createElement("div");
        overlay.id = "shorty-grid-diagnostic-markers";
        overlay.setAttribute("aria-hidden", "true");
        preview.body.append(overlay);
    }
    if (!result.supported) {
        const item = preview.createElement("p");
        item.textContent = "Das markierte Raster verwendet keine Core-Grid-Foundation.";
        output.append(item);
        overlay.replaceChildren();
        return;
    }
    if (!result.diagnostics.length) {
        const item = preview.createElement("p");
        item.textContent = result.checked === 0
            ? "Keine Platzierungen geprüft. Im erfassten Raster wurden keine Foundation-Platzierungen gefunden."
            : `Keine Platzierungsfehler gefunden (${result.checked} Platzierung(en) geprüft).`;
        output.append(item);
        overlay.replaceChildren();
        return;
    }
    const errors = result.diagnostics.filter(({ severity }) => severity === "error").length;
    const uncertain = result.diagnostics.length - errors;
    const summary = preview.createElement("p");
    summary.textContent = `${result.checked} Platzierung(en) geprüft; ${errors} Fehler, ${uncertain} nicht eindeutig prüfbar.`;
    output.append(summary);
    for (const diagnostic of result.diagnostics) {
        const item = preview.createElement("p");
        item.textContent = diagnostic.message;
        item.dataset.severity = diagnostic.severity;
        output.append(item);
        const rect = diagnostic.element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const marker = preview.createElement("div");
        marker.className = `shorty-grid-diagnostic-marker ${diagnostic.severity}`;
        marker.style.left = `${rect.left}px`;
        marker.style.top = `${rect.top}px`;
        marker.style.width = `${rect.width}px`;
        marker.style.height = `${rect.height}px`;
        const label = preview.createElement("span");
        label.textContent = diagnostic.message;
        marker.append(label);
        overlay.append(marker);
    }
}
