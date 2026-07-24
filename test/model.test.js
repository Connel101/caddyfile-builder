import test from "node:test";
import assert from "node:assert/strict";

import {
    createBuilder,
    createDraft,
    createSite,
    formatJson,
    migrateDraft,
    quoteCaddyToken,
    serializeCaddyfile,
    validateBuilder
} from "../js/model.js";

test("serializes the default reverse proxy recipe", () => {
    const caddyfile = serializeCaddyfile(createBuilder());
    assert.match(caddyfile, /^example\.com \{/);
    assert.match(caddyfile, /\treverse_proxy localhost:3000/);
    assert.match(caddyfile, /\tencode zstd gzip/);
    assert.ok(caddyfile.endsWith("\n"));
});

test("serializes every guided recipe and global options", () => {
    const reverseProxy = createSite();
    reverseProxy.addresses = "proxy.example.com";
    reverseProxy.upstreams = "localhost:3000\nlocalhost:3001";

    const staticSite = createSite();
    staticSite.addresses = "files.example.com";
    staticSite.recipe = "static";
    staticSite.root = "/srv/my site";
    staticSite.browse = true;

    const redirect = createSite();
    redirect.addresses = "old.example.com";
    redirect.recipe = "redirect";
    redirect.redirectTarget = "https://new.example.com{uri}";
    redirect.redirectStatus = "308";

    const response = createSite();
    response.addresses = "health.example.com";
    response.recipe = "respond";
    response.responseBody = "Everything is healthy";
    response.responseStatus = "200";

    const caddyfile = serializeCaddyfile({
        email: "admin@example.com",
        debug: true,
        sites: [reverseProxy, staticSite, redirect, response]
    });

    assert.match(caddyfile, /email admin@example\.com/);
    assert.match(caddyfile, /\tdebug/);
    assert.match(caddyfile, /reverse_proxy localhost:3000 localhost:3001/);
    assert.match(caddyfile, /root \* "\/srv\/my site"/);
    assert.match(caddyfile, /file_server browse/);
    assert.match(caddyfile, /redir https:\/\/new\.example\.com\{uri\} 308/);
    assert.match(caddyfile, /respond "Everything is healthy" 200/);
});

test("serializes headers, logging, and TLS options in stable order", () => {
    const site = createSite();
    site.tlsMode = "custom";
    site.tlsCert = "/certs/site cert.pem";
    site.tlsKey = "/certs/site.key";
    site.headers = [{ name: "X-Robots-Tag", value: "noindex, nofollow" }];
    site.accessLog = true;

    const first = serializeCaddyfile({ email: "", debug: false, sites: [site] });
    const second = serializeCaddyfile({ email: "", debug: false, sites: [site] });

    assert.equal(first, second);
    assert.ok(first.indexOf("\ttls") < first.indexOf("\tencode"));
    assert.ok(first.indexOf("\theader") < first.indexOf("\tlog"));
    assert.match(first, /"\/certs\/site cert\.pem"/);
    assert.match(first, /"noindex, nofollow"/);
});

test("quotes tokens containing whitespace, comments, quotes, and slashes", () => {
    assert.equal(quoteCaddyToken("plain-value"), "plain-value");
    assert.equal(quoteCaddyToken("two words"), "\"two words\"");
    assert.equal(quoteCaddyToken("value#comment"), "\"value#comment\"");
    assert.equal(quoteCaddyToken('a"b'), '"a\\"b"');
    assert.equal(quoteCaddyToken("C:\\site files"), "\"C:\\\\site files\"");
});

test("validates required guided fields", () => {
    const builder = createBuilder();
    builder.sites[0].addresses = "";
    builder.sites[0].upstreams = "";
    assert.deepEqual(validateBuilder(builder), [
        "Site 1: enter at least one site address.",
        "Site 1: enter at least one reverse proxy upstream."
    ]);
});

test("pretty prints JSON and requires a top-level object", () => {
    assert.equal(formatJson('{"apps":{}}'), '{\n  "apps": {}\n}\n');
    assert.throws(() => formatJson("[]"), /top level/);
    assert.throws(() => formatJson("{"), /JSON/);
});

test("restores a versioned draft and normalizes missing fields", () => {
    const draft = createDraft();
    draft.builder.sites[0].recipe = "static";
    draft.builder.sites[0].root = "/var/www";

    const restored = migrateDraft(JSON.parse(JSON.stringify(draft)));
    assert.equal(restored.builder.sites[0].recipe, "static");
    assert.equal(restored.builder.sites[0].root, "/var/www");
    assert.equal(restored.version, 1);
});

test("rejects unknown draft versions", () => {
    assert.equal(migrateDraft({ version: 99 }), null);
    assert.equal(migrateDraft(null), null);
});
