# Web converter hosting

Decision: host `packages/web/dist` as a static site on GitHub Pages, from the same repo. It is free, needs no extra account beyond the repo owner's, and the deploy comes from the same tests and build as the plugin.

Status: **not enabled.** `.github/workflows/pages.yml` is in the repo but disabled: it has no push trigger (manual `workflow_dispatch` only), and both jobs are skipped unless the repository variable `ENABLE_PAGES` is `true`.

Why it works as a plain static site:

- Vite builds with `base: "./"`, so it runs under the project path `https://redtorchsecuritysolutions.github.io/highlights-hub/`.
- The Content Security Policy is a `<meta>` tag in `index.html` (`default-src 'none'; connect-src 'none'; ...`), so it applies without server headers. GitHub Pages cannot set custom headers; `frame-ancestors` (not supported in a meta tag) is therefore not set.
- Everything is bundled (pdf.js, sql.js WASM inline); nothing is fetched after load. Evidence: `docs/web-network-check.json`.
- Size: about 2.2 MB total, 0.9 MB gzipped.

To enable (repo owner, after the first push):

1. Settings > Pages > Build and deployment > Source: **GitHub Actions**.
2. Settings > Secrets and variables > Actions > Variables: add `ENABLE_PAGES` = `true`.
3. Actions > **pages** > Run workflow. To deploy on every push to `main` instead, add `push: { branches: [main] }` under `on:`.
4. Open `https://redtorchsecuritysolutions.github.io/highlights-hub/` and convert a fixture file. (`npm run check:web-network` checks the local build only; it does not take a URL.)

A custom domain is optional and would be a separate decision (DNS plus a `CNAME`); not needed for launch.
