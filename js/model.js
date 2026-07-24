export const DRAFT_VERSION = 1;

export function createSite() {
    return {
        addresses: "example.com",
        recipe: "reverse_proxy",
        upstreams: "localhost:3000",
        root: "/srv",
        browse: false,
        redirectTarget: "https://www.example.com{uri}",
        redirectStatus: "308",
        responseBody: "Hello from Caddy",
        responseStatus: "200",
        encodeZstd: true,
        encodeGzip: true,
        accessLog: false,
        tlsMode: "automatic",
        tlsCert: "",
        tlsKey: "",
        headers: []
    };
}

export function createBuilder() {
    return {
        email: "",
        debug: false,
        sites: [createSite()]
    };
}

export function createDraft() {
    return {
        version: DRAFT_VERSION,
        mode: "builder",
        activeView: "builder",
        builder: createBuilder(),
        editor: {
            format: "caddyfile",
            text: "",
            filename: "Caddyfile"
        },
        updatedAt: new Date().toISOString()
    };
}

export function migrateDraft(value) {
    if (!value || typeof value !== "object") {
        return null;
    }

    if (value.version !== DRAFT_VERSION) {
        return null;
    }

    const base = createDraft();
    const mode = value.mode === "editor" ? "editor" : "builder";
    const format = value.editor?.format === "json" ? "json" : "caddyfile";

    return {
        ...base,
        ...value,
        version: DRAFT_VERSION,
        mode,
        activeView: mode === "editor" ? format : validView(value.activeView),
        builder: normalizeBuilder(value.builder),
        editor: {
            format,
            text: typeof value.editor?.text === "string" ? value.editor.text : "",
            filename: cleanFilename(value.editor?.filename, format)
        }
    };
}

function validView(view) {
    return ["builder", "caddyfile", "json"].includes(view) ? view : "builder";
}

function normalizeBuilder(builder) {
    const base = createBuilder();
    if (!builder || typeof builder !== "object") {
        return base;
    }

    const sites = Array.isArray(builder.sites)
        ? builder.sites.map(normalizeSite).filter(Boolean)
        : [];

    return {
        email: typeof builder.email === "string" ? builder.email : "",
        debug: Boolean(builder.debug),
        sites: sites.length ? sites : [createSite()]
    };
}

function normalizeSite(site) {
    if (!site || typeof site !== "object") {
        return null;
    }

    const base = createSite();
    const recipes = ["reverse_proxy", "static", "redirect", "respond"];
    const tlsModes = ["automatic", "internal", "custom"];

    return {
        ...base,
        ...site,
        addresses: stringValue(site.addresses, base.addresses),
        recipe: recipes.includes(site.recipe) ? site.recipe : base.recipe,
        tlsMode: tlsModes.includes(site.tlsMode) ? site.tlsMode : base.tlsMode,
        headers: Array.isArray(site.headers)
            ? site.headers.map((header) => ({
                name: stringValue(header?.name),
                value: stringValue(header?.value)
            }))
            : [],
        browse: Boolean(site.browse),
        encodeZstd: Boolean(site.encodeZstd),
        encodeGzip: Boolean(site.encodeGzip),
        accessLog: Boolean(site.accessLog)
    };
}

function stringValue(value, fallback = "") {
    return typeof value === "string" ? value : fallback;
}

function cleanFilename(filename, format) {
    if (typeof filename !== "string" || !filename.trim()) {
        return format === "json" ? "caddy.json" : "Caddyfile";
    }
    return filename.split(/[\\/]/).pop();
}

export function parseAddresses(value) {
    return value
        .split(/[\n,]+/)
        .map((address) => address.trim())
        .filter(Boolean);
}

export function quoteCaddyToken(value) {
    const text = String(value ?? "");
    if (text && !/[\s#"'`]/.test(text)) {
        return text;
    }

    return `"${text
        .replaceAll("\\", "\\\\")
        .replaceAll("\"", "\\\"")
        .replaceAll("\r", "\\r")
        .replaceAll("\n", "\\n")}"`;
}

export function validateBuilder(builder) {
    const errors = [];
    if (!builder.sites.length) {
        errors.push("Add at least one site.");
    }

    builder.sites.forEach((site, index) => {
        const label = `Site ${index + 1}`;
        const addresses = parseAddresses(site.addresses);

        if (!addresses.length) {
            errors.push(`${label}: enter at least one site address.`);
        }
        if (addresses.some((address) => /\s/.test(address))) {
            errors.push(`${label}: site addresses cannot contain spaces.`);
        }

        if (site.recipe === "reverse_proxy" && !splitLines(site.upstreams).length) {
            errors.push(`${label}: enter at least one reverse proxy upstream.`);
        }
        if (site.recipe === "static" && !site.root.trim()) {
            errors.push(`${label}: enter a root directory.`);
        }
        if (site.recipe === "redirect" && !site.redirectTarget.trim()) {
            errors.push(`${label}: enter a redirect destination.`);
        }
        if (site.recipe === "respond" && !validStatus(site.responseStatus)) {
            errors.push(`${label}: response status must be between 100 and 599.`);
        }
        if (site.recipe === "redirect" && !validStatus(site.redirectStatus)) {
            errors.push(`${label}: redirect status must be between 300 and 399.`);
        }
        if (site.tlsMode === "custom" && (!site.tlsCert.trim() || !site.tlsKey.trim())) {
            errors.push(`${label}: custom TLS requires both certificate and key paths.`);
        }
        site.headers.forEach((header, headerIndex) => {
            if (!header.name.trim()) {
                errors.push(`${label}: header ${headerIndex + 1} needs a name.`);
            }
        });
    });

    return errors;
}

function validStatus(value) {
    const status = Number(value);
    return Number.isInteger(status) && status >= 100 && status <= 599;
}

function splitLines(value) {
    return String(value ?? "")
        .split(/\n+/)
        .map((item) => item.trim())
        .filter(Boolean);
}

export function serializeCaddyfile(builder) {
    const lines = [];
    const globalLines = [];

    if (builder.email.trim()) {
        globalLines.push(`\temail ${quoteCaddyToken(builder.email.trim())}`);
    }
    if (builder.debug) {
        globalLines.push("\tdebug");
    }
    if (globalLines.length) {
        lines.push("{", ...globalLines, "}", "");
    }

    builder.sites.forEach((site, index) => {
        const addresses = parseAddresses(site.addresses).join(", ");
        lines.push(`${addresses} {`);

        if (site.tlsMode === "internal") {
            lines.push("\ttls internal");
        } else if (site.tlsMode === "custom") {
            lines.push(`\ttls ${quoteCaddyToken(site.tlsCert.trim())} ${quoteCaddyToken(site.tlsKey.trim())}`);
        }

        const encodings = [];
        if (site.encodeZstd) encodings.push("zstd");
        if (site.encodeGzip) encodings.push("gzip");
        if (encodings.length) {
            lines.push(`\tencode ${encodings.join(" ")}`);
        }

        if (site.headers.length) {
            lines.push("\theader {");
            site.headers.forEach((header) => {
                lines.push(`\t\t${quoteCaddyToken(header.name.trim())} ${quoteCaddyToken(header.value)}`);
            });
            lines.push("\t}");
        }

        if (site.accessLog) {
            lines.push("\tlog");
        }

        lines.push(...serializeRecipe(site));
        lines.push("}");
        if (index < builder.sites.length - 1) {
            lines.push("");
        }
    });

    return `${lines.join("\n")}\n`;
}

function serializeRecipe(site) {
    if (site.recipe === "static") {
        const lines = [`\troot * ${quoteCaddyToken(site.root.trim())}`];
        lines.push(site.browse ? "\tfile_server browse" : "\tfile_server");
        return lines;
    }

    if (site.recipe === "redirect") {
        return [`\tredir ${quoteCaddyToken(site.redirectTarget.trim())} ${site.redirectStatus}`];
    }

    if (site.recipe === "respond") {
        return [`\trespond ${quoteCaddyToken(site.responseBody)} ${site.responseStatus}`];
    }

    const upstreams = splitLines(site.upstreams).map(quoteCaddyToken);
    return [`\treverse_proxy ${upstreams.join(" ")}`];
}

export function formatJson(text) {
    const value = JSON.parse(text);
    if (!value || Array.isArray(value) || typeof value !== "object") {
        throw new Error("Caddy JSON must contain an object at the top level.");
    }
    return `${JSON.stringify(value, null, 2)}\n`;
}
