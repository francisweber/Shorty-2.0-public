// Browser-only preferences. No project files or content data are modified.
export function defaults() {
    return { version: 1, hidden: [], collapsed: [], width: "full", outlines: false, grid: false, pinned: false };
}

function identifiers(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((id) => typeof id === "string" && id.length > 0 && id.length <= 512
        && !/[\x00-\x1f\x7f]/.test(id)).slice(0, 2048))].sort();
}

export function normalize(value) {
    const state = defaults();
    if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== 1) return state;
    state.hidden = identifiers(value.hidden);
    state.collapsed = identifiers(value.collapsed);
    if (["full", "768", "390"].includes(value.width)) state.width = value.width;
    for (const key of ["outlines", "grid", "pinned"]) if (typeof value[key] === "boolean") state[key] = value[key];
    return state;
}

export function prune(state, areaIds, disclosureIds) {
    return normalize({ ...state,
        hidden: state.hidden.filter((id) => areaIds.has(id)),
        collapsed: state.collapsed.filter((id) => disclosureIds.has(id)),
    });
}

export function createStore(projectId, accessStorage) {
    // Missing identity disables persistence instead of sharing an unsafe fallback key.
    const key = /^[a-f0-9]{64}$/.test(projectId || "") ? `shorty:inspector:v1:${projectId}` : null;
    return {
        read() {
            try {
                const raw = key && accessStorage().getItem(key);
                return raw && raw.length <= 128 * 1024 ? normalize(JSON.parse(raw)) : defaults();
            } catch { return defaults(); }
        },
        save(state) {
            try { if (key) accessStorage().setItem(key, JSON.stringify(normalize(state))); } catch { /* Optional browser storage. */ }
        },
        clear() {
            try { if (key) accessStorage().removeItem(key); } catch { /* Session reset still works. */ }
        },
    };
}
