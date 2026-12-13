// esbuild plugins shared by host builds.
import { fileURLToPath } from "node:url";

const coreSrc = fileURLToPath(new URL("../packages/core/src/", import.meta.url));

/** Bundle @highlights-hub/core from source (never a stale dist/). */
export const coreFromSource = {
  name: "hh-core-source",
  setup(build) {
    build.onResolve({ filter: /^@highlights-hub\/core(\/host\/sqljs)?$/ }, (a) => ({
      path: a.path.endsWith("/host/sqljs") ? coreSrc + "host/sqljs.ts" : coreSrc + "index.ts",
    }));
  },
};

/**
 * Core falls back to `import("sql.js")` / `import("pdfjs-dist/...")` when no
 * module is injected. Hosts always inject (inline sql.js, Obsidian's pdf.js),
 * so replace those fallbacks with stubs instead of bundling Node builds.
 */
export const stubCoreFallbacks = {
  name: "hh-stub-fallbacks",
  setup(build) {
    build.onResolve({ filter: /^(sql\.js|pdfjs-dist\/legacy\/build\/pdf\.mjs)$/ }, (a) => ({ path: a.path, namespace: "hh-stub" }));
    build.onLoad({ filter: /.*/, namespace: "hh-stub" }, (a) => ({
      contents: `const fail = () => { throw new Error(${JSON.stringify(a.path + " is not bundled; the host must inject it")}); };\nexport default fail;\nexport const getDocument = fail;\n`,
      loader: "js",
    }));
  },
};

/** Vite variant of `stubCoreFallbacks`. */
export function viteStubCoreFallbacks() {
  const ids = new Set(["sql.js", "pdfjs-dist/legacy/build/pdf.mjs"]);
  return {
    name: "hh-stub-fallbacks",
    enforce: "pre",
    resolveId(id) {
      return ids.has(id) ? "\0hh-stub:" + id : null;
    },
    load(id) {
      if (!id.startsWith("\0hh-stub:")) return null;
      const name = id.slice("\0hh-stub:".length);
      return `const fail = () => { throw new Error(${JSON.stringify(name + " is not bundled; the host must inject it")}); };\nexport default fail;\nexport const getDocument = fail;\n`;
    },
  };
}
