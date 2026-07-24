import test from "node:test";
import assert from "node:assert/strict";

import { createDraft } from "../js/model.js";
import { clearDraft, DRAFT_KEY, readDraft, writeDraft } from "../js/storage.js";

function memoryStorage() {
    const values = new Map();
    return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => values.delete(key)
    };
}

test("writes, reads, and clears one local draft", () => {
    const storage = memoryStorage();
    const draft = createDraft();
    draft.builder.email = "admin@example.com";

    writeDraft(draft, storage);
    assert.equal(readDraft(storage).builder.email, "admin@example.com");
    assert.ok(storage.getItem(DRAFT_KEY));

    clearDraft(storage);
    assert.equal(readDraft(storage), null);
});

test("ignores corrupt local storage", () => {
    const storage = memoryStorage();
    storage.setItem(DRAFT_KEY, "{broken");
    assert.equal(readDraft(storage), null);
});
