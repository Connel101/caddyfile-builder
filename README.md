# Caddyfile Builder

A small, privacy-friendly web app for creating and editing
[Caddy](https://caddyserver.com/) configurations. It runs entirely in the
browser and can be hosted as a static site on GitHub Pages.

## What it does

- Builds reverse proxy, static file, redirect, and simple response recipes.
- Adds common options such as compression, headers, access logs, and TLS.
- Imports existing Caddyfiles and native JSON configurations.
- Formats Caddyfiles with Caddy's official formatter.
- Adapts stock Caddyfile directives to readable native JSON.
- Saves one draft locally in the browser.
- Copies or downloads formatted `Caddyfile` and `caddy.json` files.

Configuration contents are never uploaded. The app has no backend. The draft is
stored in your browser's `localStorage`, so clear it after working with secrets
on a shared device.

## Limitations

The in-browser adapter includes the modules from a stock Caddy build. A
Caddyfile that uses third-party modules can still be edited and formatted, but
it cannot be adapted unless those modules are compiled into the WebAssembly
bundle.

The syntax check adapts a Caddyfile but does not provision modules or inspect
files on your server. Always run this before deployment:

```sh
caddy validate --config Caddyfile
```

Native JSON cannot be converted back into a Caddyfile in the general case.


## Contributing

Issues and focused pull requests are welcome. Please keep changes readable:

- Prefer small functions with explicit names.
- Keep configuration generation in pure functions where possible.
- Add a test for every serializer or draft-format change.
- Comment decisions and Caddy-specific behavior, not obvious syntax.
- Avoid dependencies unless they remove more complexity than they add.

## License

[MIT](LICENSE)
