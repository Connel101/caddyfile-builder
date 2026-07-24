import {
    createDraft,
    createSite,
    formatJson,
    serializeCaddyfile,
    validateBuilder
} from "./model.js";
import { clearDraft, readDraft, writeDraft } from "./storage.js";
import { loadCaddyTools } from "./wasm.js";

const MAX_FILE_SIZE = 1024 * 1024;
const SAVE_DELAY = 350;
const BUILD_DELAY = 250;

const elements = {
    welcome: document.querySelector("#welcome"),
    workspace: document.querySelector("#workspace"),
    engineStatus: document.querySelector("#engine-status"),
    saveStatus: document.querySelector("#save-status"),
    resumeButton: document.querySelector("#resume-button"),
    resumeDescription: document.querySelector("#resume-description"),
    builderPanel: document.querySelector("#builder-panel"),
    outputPanel: document.querySelector("#output-panel"),
    siteList: document.querySelector("#site-list"),
    globalEmail: document.querySelector("#global-email"),
    globalDebug: document.querySelector("#global-debug"),
    editor: document.querySelector("#config-editor"),
    messagePanel: document.querySelector("#message-panel"),
    outputKind: document.querySelector("#output-kind"),
    editorModeLabel: document.querySelector("#editor-mode-label"),
    editorLabel: document.querySelector("#editor-label-text"),
    cursorPosition: document.querySelector("#cursor-position"),
    editButton: document.querySelector("#edit-manually-button"),
    formatButton: document.querySelector("#format-button"),
    checkButton: document.querySelector("#check-button"),
    fileInput: document.querySelector("#file-input"),
    confirmDialog: document.querySelector("#confirm-dialog"),
    confirmTitle: document.querySelector("#confirm-title"),
    confirmMessage: document.querySelector("#confirm-message")
};

let state = createDraft();
let savedDraft = readDraft();
let caddyTools = null;
let toolsError = null;
let saveTimer = null;
let buildTimer = null;
let generationId = 0;
let generated = {
    caddyfile: serializeCaddyfile(state.builder),
    json: "",
    warnings: [],
    error: ""
};

initialize();

function initialize() {
    bindStaticEvents();
    showResumeOption();
    startTools();
}

function bindStaticEvents() {
    document.querySelector("#start-builder-button").addEventListener("click", () => startBuilder());
    document.querySelector("#start-upload-button").addEventListener("click", openFilePicker);
    document.querySelector("#resume-button").addEventListener("click", resumeDraft);
    document.querySelector("#new-button").addEventListener("click", newConfiguration);
    document.querySelector("#upload-button").addEventListener("click", openFilePicker);
    document.querySelector("#clear-draft-button").addEventListener("click", clearSavedWork);
    document.querySelector("#add-site-button").addEventListener("click", addSite);
    document.querySelector("#copy-button").addEventListener("click", copyOutput);
    document.querySelector("#download-button").addEventListener("click", downloadOutput);
    elements.editButton.addEventListener("click", editManually);
    elements.formatButton.addEventListener("click", formatOutput);
    elements.checkButton.addEventListener("click", checkSyntax);
    elements.fileInput.addEventListener("change", handleFileInput);
    elements.globalEmail.addEventListener("input", updateGlobalOptions);
    elements.globalDebug.addEventListener("change", updateGlobalOptions);
    elements.siteList.addEventListener("input", updateSiteField);
    elements.siteList.addEventListener("change", updateSiteField);
    elements.siteList.addEventListener("click", handleSiteAction);
    elements.editor.addEventListener("input", handleEditorInput);
    elements.editor.addEventListener("keydown", handleEditorKeydown);
    elements.editor.addEventListener("click", updateCursorPosition);
    elements.editor.addEventListener("keyup", updateCursorPosition);

    document.querySelectorAll(".workspace-tab").forEach((tab) => {
        tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    document.body.addEventListener("dragover", (event) => {
        event.preventDefault();
    });
    document.body.addEventListener("drop", handleDrop);
}

async function startTools() {
    try {
        caddyTools = await loadCaddyTools();
        setEngineStatus("ready", "Caddy tools ready");
        scheduleGeneration(true);
    } catch (error) {
        toolsError = error;
        setEngineStatus("error", "Caddy tools unavailable");
        if (!elements.workspace.classList.contains("hidden")) {
            showMessage(`Caddy tools could not start: ${error.message}`, "error");
        }
        updateActionAvailability();
    }
}

function setEngineStatus(status, label) {
    elements.engineStatus.dataset.state = status;
    elements.engineStatus.lastElementChild.textContent = label;
}

function showResumeOption() {
    if (!savedDraft) {
        elements.resumeButton.classList.add("hidden");
        return;
    }

    const updated = new Date(savedDraft.updatedAt);
    const time = Number.isNaN(updated.getTime())
        ? "a previous visit"
        : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(updated);
    elements.resumeDescription.textContent = `Last saved ${time}. Stored only on this device.`;
    elements.resumeButton.classList.remove("hidden");
}

function startBuilder() {
    state = createDraft();
    state.mode = "builder";
    state.activeView = "builder";
    generated = {
        caddyfile: serializeCaddyfile(state.builder),
        json: "",
        warnings: [],
        error: ""
    };
    openWorkspace();
    renderBuilder();
    switchView("builder");
    scheduleGeneration(true);
    scheduleSave();
}

function resumeDraft() {
    state = savedDraft;
    openWorkspace();
    if (state.mode === "builder") {
        renderBuilder();
    }
    switchView(state.activeView);
    scheduleGeneration(true);
}

function openWorkspace() {
    elements.welcome.classList.add("hidden");
    elements.workspace.classList.remove("hidden");
}

async function newConfiguration() {
    if (!elements.workspace.classList.contains("hidden")) {
        const confirmed = await confirmAction(
            "Start a new configuration?",
            "Your current local draft will be replaced."
        );
        if (!confirmed) return;
    }
    clearDraft();
    savedDraft = null;
    showResumeOption();
    startBuilder();
}

async function clearSavedWork() {
    if (!savedDraft && elements.workspace.classList.contains("hidden")) {
        return;
    }

    const confirmed = await confirmAction(
        "Clear the saved draft?",
        "This removes the browser copy from this device. It cannot be recovered."
    );
    if (!confirmed) return;

    window.clearTimeout(saveTimer);
    clearDraft();
    savedDraft = null;
    state = createDraft();
    showResumeOption();
    elements.workspace.classList.add("hidden");
    elements.welcome.classList.remove("hidden");
}

function confirmAction(title, message) {
    if (typeof elements.confirmDialog.showModal !== "function") {
        return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    }

    elements.confirmTitle.textContent = title;
    elements.confirmMessage.textContent = message;
    elements.confirmDialog.showModal();

    return new Promise((resolve) => {
        elements.confirmDialog.addEventListener("close", () => {
            resolve(elements.confirmDialog.returnValue === "confirm");
        }, { once: true });
    });
}

function renderBuilder() {
    elements.globalEmail.value = state.builder.email;
    elements.globalDebug.checked = state.builder.debug;
    elements.siteList.innerHTML = state.builder.sites.length
        ? state.builder.sites.map(siteTemplate).join("")
        : '<div class="empty-note">No sites yet. Add a site to begin.</div>';
}

function siteTemplate(site, index) {
    const recipeFields = recipeTemplate(site, index);
    const customTls = site.tlsMode === "custom"
        ? `
            <div class="field-grid two-columns">
                ${inputField(index, "tlsCert", "Certificate path", site.tlsCert, "/etc/caddy/cert.pem")}
                ${inputField(index, "tlsKey", "Private key path", site.tlsKey, "/etc/caddy/key.pem")}
            </div>`
        : "";

    return `
        <article class="site-card" data-site-card="${index}">
            <div class="site-card-heading">
                <h2><span class="site-number">${index + 1}</span>Site ${index + 1}</h2>
                <div class="site-actions">
                    <button class="btn btn-ghost btn-xs" type="button" data-action="up" data-index="${index}" aria-label="Move site ${index + 1} up" ${index === 0 ? "disabled" : ""}>↑</button>
                    <button class="btn btn-ghost btn-xs" type="button" data-action="down" data-index="${index}" aria-label="Move site ${index + 1} down" ${index === state.builder.sites.length - 1 ? "disabled" : ""}>↓</button>
                    <button class="btn btn-ghost btn-xs" type="button" data-action="remove-site" data-index="${index}" aria-label="Remove site ${index + 1}">Remove</button>
                </div>
            </div>

            <div class="field-grid two-columns">
                <label class="field">
                    <span>Site address</span>
                    <textarea class="textarea textarea-bordered" data-index="${index}" data-field="addresses" placeholder="example.com">${escapeHtml(site.addresses)}</textarea>
                    <small>Separate multiple addresses with commas or new lines. Use http:// for HTTP-only sites.</small>
                </label>
                <label class="field">
                    <span>Primary recipe</span>
                    <select class="select select-bordered" data-index="${index}" data-field="recipe">
                        ${option("reverse_proxy", "Reverse proxy", site.recipe)}
                        ${option("static", "Static files", site.recipe)}
                        ${option("redirect", "Redirect", site.recipe)}
                        ${option("respond", "Simple response", site.recipe)}
                    </select>
                    <small>Choose the main job for this site.</small>
                </label>
            </div>

            <div class="recipe-fields">${recipeFields}</div>

            <details class="extras-panel">
                <summary>Optional extras</summary>
                <div class="extras-content">
                    <div>
                        <p class="group-label">Compression and logging</p>
                        <div class="check-row">
                            ${checkbox(index, "encodeZstd", "Zstandard", site.encodeZstd)}
                            ${checkbox(index, "encodeGzip", "Gzip", site.encodeGzip)}
                            ${checkbox(index, "accessLog", "Access log", site.accessLog)}
                        </div>
                    </div>

                    <label class="field">
                        <span>TLS mode</span>
                        <select class="select select-bordered" data-index="${index}" data-field="tlsMode">
                            ${option("automatic", "Automatic HTTPS (default)", site.tlsMode)}
                            ${option("internal", "Internal certificate", site.tlsMode)}
                            ${option("custom", "Certificate and key files", site.tlsMode)}
                        </select>
                    </label>
                    ${customTls}

                    <div>
                        <div class="section-heading">
                            <div>
                                <p class="group-label">Response headers</p>
                                <p class="field-help">Add headers Caddy should set on responses.</p>
                            </div>
                            <button class="btn btn-outline btn-xs" type="button" data-action="add-header" data-index="${index}">Add header</button>
                        </div>
                        <div class="headers-list">
                            ${site.headers.length ? site.headers.map((header, headerIndex) => headerTemplate(header, index, headerIndex)).join("") : '<p class="field-help">No custom headers.</p>'}
                        </div>
                    </div>
                </div>
            </details>
        </article>`;
}

function recipeTemplate(site, index) {
    if (site.recipe === "static") {
        return `
            <div class="field-grid two-columns">
                ${inputField(index, "root", "Root directory", site.root, "/srv")}
                <label class="toggle-field">
                    <span><strong>Directory browsing</strong><small>Show a file listing when no index exists.</small></span>
                    <input class="toggle toggle-primary" type="checkbox" data-index="${index}" data-field="browse" ${site.browse ? "checked" : ""}>
                </label>
            </div>`;
    }

    if (site.recipe === "redirect") {
        return `
            <div class="field-grid two-columns">
                ${inputField(index, "redirectTarget", "Destination", site.redirectTarget, "https://www.example.com{uri}")}
                <label class="field">
                    <span>Status code</span>
                    <select class="select select-bordered" data-index="${index}" data-field="redirectStatus">
                        ${option("301", "301 — Permanent", site.redirectStatus)}
                        ${option("302", "302 — Temporary", site.redirectStatus)}
                        ${option("307", "307 — Temporary, preserve method", site.redirectStatus)}
                        ${option("308", "308 — Permanent, preserve method", site.redirectStatus)}
                    </select>
                </label>
            </div>`;
    }

    if (site.recipe === "respond") {
        return `
            <div class="field-grid two-columns">
                ${inputField(index, "responseBody", "Response body", site.responseBody, "Hello from Caddy")}
                ${inputField(index, "responseStatus", "Status code", site.responseStatus, "200", "number")}
            </div>`;
    }

    return `
        <label class="field">
            <span>Upstreams</span>
            <textarea class="textarea textarea-bordered" data-index="${index}" data-field="upstreams" placeholder="localhost:3000">${escapeHtml(site.upstreams)}</textarea>
            <small>Enter one upstream per line, such as localhost:3000 or https://backend:8443.</small>
        </label>`;
}

function inputField(index, field, label, value, placeholder, type = "text") {
    return `
        <label class="field">
            <span>${label}</span>
            <input class="input input-bordered" type="${type}" data-index="${index}" data-field="${field}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">
        </label>`;
}

function checkbox(index, field, label, checked) {
    return `
        <label class="check-label">
            <input class="checkbox checkbox-primary checkbox-sm" type="checkbox" data-index="${index}" data-field="${field}" ${checked ? "checked" : ""}>
            ${label}
        </label>`;
}

function option(value, label, selected) {
    return `<option value="${value}" ${value === selected ? "selected" : ""}>${label}</option>`;
}

function headerTemplate(header, siteIndex, headerIndex) {
    return `
        <div class="header-row">
            <input class="input input-bordered input-sm" data-index="${siteIndex}" data-header-index="${headerIndex}" data-header-field="name" value="${escapeHtml(header.name)}" placeholder="Header name" aria-label="Header name">
            <input class="input input-bordered input-sm" data-index="${siteIndex}" data-header-index="${headerIndex}" data-header-field="value" value="${escapeHtml(header.value)}" placeholder="Header value" aria-label="Header value">
            <button class="btn btn-ghost btn-sm" type="button" data-action="remove-header" data-index="${siteIndex}" data-header-index="${headerIndex}" aria-label="Remove header">×</button>
        </div>`;
}

function updateGlobalOptions() {
    state.builder.email = elements.globalEmail.value;
    state.builder.debug = elements.globalDebug.checked;
    builderChanged();
}

function updateSiteField(event) {
    const target = event.target;
    const index = Number(target.dataset.index);
    const site = state.builder.sites[index];
    if (!site) return;

    if (target.dataset.headerField !== undefined) {
        const header = site.headers[Number(target.dataset.headerIndex)];
        if (header) {
            header[target.dataset.headerField] = target.value;
            builderChanged();
        }
        return;
    }

    const field = target.dataset.field;
    if (!field) return;
    site[field] = target.type === "checkbox" ? target.checked : target.value;

    if (event.type === "change" && (field === "recipe" || field === "tlsMode")) {
        renderBuilder();
    }
    builderChanged();
}

function handleSiteAction(event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const index = Number(button.dataset.index);
    const action = button.dataset.action;

    if (action === "add-header") {
        state.builder.sites[index].headers.push({ name: "", value: "" });
    } else if (action === "remove-header") {
        state.builder.sites[index].headers.splice(Number(button.dataset.headerIndex), 1);
    } else if (action === "remove-site") {
        state.builder.sites.splice(index, 1);
    } else if (action === "up" && index > 0) {
        swapSites(index, index - 1);
    } else if (action === "down" && index < state.builder.sites.length - 1) {
        swapSites(index, index + 1);
    } else {
        return;
    }

    renderBuilder();
    builderChanged();
}

function swapSites(first, second) {
    [state.builder.sites[first], state.builder.sites[second]] = [
        state.builder.sites[second],
        state.builder.sites[first]
    ];
}

function addSite() {
    const site = createSite();
    site.addresses = `site${state.builder.sites.length + 1}.example.com`;
    state.builder.sites.push(site);
    renderBuilder();
    builderChanged();
    document.querySelector(`[data-site-card="${state.builder.sites.length - 1}"]`)?.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

function builderChanged() {
    state.mode = "builder";
    scheduleGeneration();
    scheduleSave();
}

function scheduleGeneration(immediate = false) {
    window.clearTimeout(buildTimer);
    if (immediate) {
        generateOutputs();
    } else {
        buildTimer = window.setTimeout(generateOutputs, BUILD_DELAY);
    }
}

async function generateOutputs() {
    const requestId = ++generationId;

    if (state.mode === "builder") {
        const errors = validateBuilder(state.builder);
        generated.caddyfile = serializeCaddyfile(state.builder);
        generated.json = "";
        generated.warnings = [];
        generated.error = errors.join("\n");

        if (!errors.length && caddyTools) {
            try {
                generated.caddyfile = caddyTools.formatCaddyfile(generated.caddyfile);
                const adapted = caddyTools.adaptCaddyfile(generated.caddyfile);
                if (requestId !== generationId) return;
                generated.json = adapted.json;
                generated.warnings = adapted.warnings;
                generated.error = "";
            } catch (error) {
                if (requestId !== generationId) return;
                generated.error = error.message;
            }
        }
    } else if (state.editor.format === "caddyfile") {
        generated.caddyfile = state.editor.text;
        generated.json = "";
        generated.warnings = [];
        generated.error = "";
        if (caddyTools) {
            try {
                const adapted = caddyTools.adaptCaddyfile(state.editor.text);
                if (requestId !== generationId) return;
                generated.json = adapted.json;
                generated.warnings = adapted.warnings;
            } catch (error) {
                if (requestId !== generationId) return;
                generated.error = error.message;
            }
        }
    }

    if (state.activeView !== "builder") {
        renderOutput();
    }
}

function switchView(view) {
    if (view === "builder" && state.mode === "editor") return;
    if (view === "caddyfile" && state.mode === "editor" && state.editor.format === "json") return;

    state.activeView = view;
    elements.builderPanel.classList.toggle("hidden", view !== "builder");
    elements.outputPanel.classList.toggle("hidden", view === "builder");

    document.querySelectorAll(".workspace-tab").forEach((tab) => {
        const active = tab.dataset.view === view;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
    });

    if (view !== "builder") {
        renderOutput();
    }
    updateTabAvailability();
    scheduleSave();
}

function updateTabAvailability() {
    document.querySelector("#builder-tab").disabled = state.mode === "editor";
    document.querySelector("#caddyfile-tab").disabled = state.mode === "editor" && state.editor.format === "json";
    document.querySelector("#json-tab").disabled = false;
}

function renderOutput() {
    const format = state.activeView === "json" ? "json" : "caddyfile";
    const editable = state.mode === "editor" && state.editor.format === format;
    const content = editable
        ? state.editor.text
        : format === "json"
            ? generated.json
            : generated.caddyfile;

    elements.outputKind.textContent = format === "json" ? "JSON" : "Caddyfile";
    elements.editorModeLabel.textContent = editable ? "Manual editor" : "Generated preview";
    elements.editorLabel.textContent = editable
        ? `Editing ${state.editor.filename}`
        : `Generated ${format === "json" ? "native JSON" : "Caddyfile"}`;
    elements.editor.readOnly = !editable;
    if (elements.editor.value !== content) {
        elements.editor.value = content;
    }

    elements.editButton.classList.toggle("hidden", editable || !content);
    elements.formatButton.classList.toggle("hidden", format !== "caddyfile");
    elements.checkButton.textContent = format === "json" ? "Check JSON" : "Check syntax";

    if (generated.error) {
        showMessage(generated.error, "error");
    } else if (generated.warnings.length) {
        showMessage(`Caddy adapted this file with warnings:\n${generated.warnings.join("\n")}`, "warning");
    } else if (!content && format === "json") {
        const reason = toolsError
            ? `Native JSON is unavailable because Caddy tools could not load: ${toolsError.message}`
            : "Native JSON will appear after the Caddy adapter is ready.";
        showMessage(reason, toolsError ? "error" : "info");
    } else if (editable) {
        showMessage("Manual edits are saved locally on this device. Use Check syntax before deploying.", "info");
    } else {
        showMessage("Generated previews are read-only. Choose “Edit manually” to make free-form changes.", "info");
    }

    updateCursorPosition();
    updateActionAvailability();
}

function updateActionAvailability() {
    const format = state.activeView === "json" ? "json" : "caddyfile";
    const needsTools = format === "caddyfile";
    elements.formatButton.disabled = needsTools && !caddyTools;
    elements.checkButton.disabled = needsTools && !caddyTools;
    document.querySelector("#copy-button").disabled = !elements.editor.value;
    document.querySelector("#download-button").disabled = !elements.editor.value;
}

function editManually() {
    const format = state.activeView === "json" ? "json" : "caddyfile";
    const text = format === "json" ? generated.json : generated.caddyfile;
    if (!text) return;

    state.mode = "editor";
    state.editor = {
        format,
        text,
        filename: format === "json" ? "caddy.json" : "Caddyfile"
    };
    state.activeView = format;
    updateTabAvailability();
    renderOutput();
    elements.editor.focus();
    scheduleSave();
}

function handleEditorInput() {
    if (state.mode !== "editor" || elements.editor.readOnly) return;
    state.editor.text = elements.editor.value;
    generated.error = "";
    generated.warnings = [];
    scheduleGeneration();
    scheduleSave();
    updateCursorPosition();
}

function handleEditorKeydown(event) {
    if (event.key !== "Tab" || elements.editor.readOnly) return;
    event.preventDefault();

    const start = elements.editor.selectionStart;
    const end = elements.editor.selectionEnd;
    elements.editor.setRangeText("\t", start, end, "end");
    elements.editor.dispatchEvent(new Event("input", { bubbles: true }));
}

function updateCursorPosition() {
    const position = elements.editor.selectionStart ?? 0;
    const before = elements.editor.value.slice(0, position);
    const lines = before.split("\n");
    elements.cursorPosition.textContent = `Ln ${lines.length}, Col ${lines.at(-1).length + 1}`;
}

async function formatOutput() {
    if (state.activeView !== "caddyfile" || !caddyTools) return;

    try {
        const formatted = caddyTools.formatCaddyfile(elements.editor.value);
        applyPreparedText(formatted);
        showMessage("Formatted with Caddy’s official formatter.", "success");
    } catch (error) {
        showMessage(error.message, "error");
    }
}

async function checkSyntax() {
    const format = state.activeView === "json" ? "json" : "caddyfile";
    try {
        if (format === "json") {
            const formatted = formatJson(elements.editor.value);
            applyPreparedText(formatted);
            showMessage("JSON is well-formed and has a top-level object.", "success");
        } else {
            const adapted = caddyTools.adaptCaddyfile(elements.editor.value);
            generated.json = adapted.json;
            generated.warnings = adapted.warnings;
            generated.error = "";
            if (adapted.warnings.length) {
                showMessage(`Syntax is valid, with warnings:\n${adapted.warnings.join("\n")}`, "warning");
            } else {
                showMessage("Caddyfile syntax is valid and adapts to native JSON.", "success");
            }
        }
    } catch (error) {
        generated.error = error.message;
        showMessage(error.message, "error");
    }
}

async function copyOutput() {
    try {
        const text = prepareActiveOutput();
        await navigator.clipboard.writeText(text);
        showMessage("Copied the formatted configuration to your clipboard.", "success");
    } catch (error) {
        showMessage(`Could not copy: ${error.message}`, "error");
    }
}

function downloadOutput() {
    try {
        const text = prepareActiveOutput();
        const format = state.activeView === "json" ? "json" : "caddyfile";
        const filename = downloadFilename(format);
        const blob = new Blob([text], {
            type: format === "json" ? "application/json;charset=utf-8" : "text/plain;charset=utf-8"
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        showMessage(`Downloaded ${filename}.`, "success");
    } catch (error) {
        showMessage(`Could not download: ${error.message}`, "error");
    }
}

function prepareActiveOutput() {
    const format = state.activeView === "json" ? "json" : "caddyfile";
    let text = elements.editor.value;

    if (format === "json") {
        text = formatJson(text);
    } else {
        if (!caddyTools) {
            throw new Error("Caddy’s formatter is not ready.");
        }
        text = caddyTools.formatCaddyfile(text);
    }

    applyPreparedText(text);
    return text;
}

function applyPreparedText(text) {
    const format = state.activeView === "json" ? "json" : "caddyfile";
    const editable = state.mode === "editor" && state.editor.format === format;
    elements.editor.value = text;

    if (editable) {
        state.editor.text = text;
    } else {
        generated[format] = text;
    }
    scheduleSave();
}

function downloadFilename(format) {
    if (state.mode === "editor" && state.editor.format === format) {
        if (format === "json" && !state.editor.filename.toLowerCase().endsWith(".json")) {
            return "caddy.json";
        }
        return state.editor.filename;
    }
    return format === "json" ? "caddy.json" : "Caddyfile";
}

function openFilePicker() {
    elements.fileInput.value = "";
    elements.fileInput.click();
}

async function handleFileInput() {
    const [file] = elements.fileInput.files;
    if (file) await openFile(file);
}

async function handleDrop(event) {
    event.preventDefault();
    const [file] = event.dataTransfer?.files ?? [];
    if (file) await openFile(file);
}

async function openFile(file) {
    openWorkspace();
    switchView("caddyfile");

    if (file.size > MAX_FILE_SIZE) {
        showMessage("That file is larger than the 1 MiB import limit.", "error");
        return;
    }

    const text = await file.text();
    if (text.includes("\0")) {
        showMessage("That appears to be a binary file. Choose a text Caddyfile or JSON file.", "error");
        return;
    }

    const format = detectFormat(file.name, text);
    let importedText = text;
    let importError = "";

    if (format === "caddyfile") {
        try {
            caddyTools = caddyTools ?? await loadCaddyTools();
            importedText = caddyTools.formatCaddyfile(text);
        } catch (error) {
            toolsError = error;
            importError = `The file was preserved, but could not be formatted: ${error.message}`;
        }
    }

    state = createDraft();
    state.mode = "editor";
    state.activeView = format;
    state.editor = {
        format,
        text: importedText,
        filename: file.name || (format === "json" ? "caddy.json" : "Caddyfile")
    };

    if (format === "json") {
        try {
            state.editor.text = formatJson(importedText);
            generated.error = "";
        } catch (error) {
            generated.error = error.message;
        }
    }

    generated.caddyfile = format === "caddyfile" ? state.editor.text : "";
    generated.json = format === "json" ? state.editor.text : "";
    generated.warnings = [];
    updateTabAvailability();
    switchView(format);
    scheduleGeneration(true);
    if (importError) {
        showMessage(importError, "error");
    }
    scheduleSave();
}

function detectFormat(filename, text) {
    if (filename.toLowerCase().endsWith(".json")) {
        return "json";
    }
    try {
        const parsed = JSON.parse(text);
        if (parsed && !Array.isArray(parsed) && typeof parsed === "object") {
            return "json";
        }
    } catch {
        // A Caddyfile global options block can also begin with "{", so parsing is decisive.
    }
    return "caddyfile";
}

function scheduleSave() {
    window.clearTimeout(saveTimer);
    elements.saveStatus.textContent = "Saving locally…";
    saveTimer = window.setTimeout(() => {
        try {
            state = writeDraft(state);
            savedDraft = state;
            elements.saveStatus.textContent = "Saved locally";
        } catch {
            elements.saveStatus.textContent = "Could not save locally";
        }
    }, SAVE_DELAY);
}

function showMessage(message, type = "info") {
    elements.messagePanel.textContent = message;
    elements.messagePanel.className = `message-panel ${type}`;
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll("\"", "&quot;")
        .replaceAll("'", "&#039;");
}
