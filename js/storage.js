import { migrateDraft } from "./model.js";

export const DRAFT_KEY = "caddyfile-builder:draft";

export function readDraft(storage = window.localStorage) {
    try {
        const raw = storage.getItem(DRAFT_KEY);
        return raw ? migrateDraft(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}

export function writeDraft(draft, storage = window.localStorage) {
    const next = {
        ...draft,
        updatedAt: new Date().toISOString()
    };
    storage.setItem(DRAFT_KEY, JSON.stringify(next));
    return next;
}

export function clearDraft(storage = window.localStorage) {
    storage.removeItem(DRAFT_KEY);
}
