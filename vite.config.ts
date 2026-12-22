import type { IncomingMessage, ServerResponse } from "node:http";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Dev only: answer /api/* with the same handler Vercel runs in production
 * (src/server/api.ts), so local play matches the deploy.
 */
function apiDevServer(): Plugin {
  return {
    name: "atlas:api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
          }
          const method = req.method ?? "GET";
          const request = new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, {
            method,
            headers,
            body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
          });
          const { handleApi } = (await server.ssrLoadModule("/src/server/api.ts")) as typeof import("./src/server/api");
          const response = await handleApi(request);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) {
          console.error("[api]", error);
          res.statusCode = 500;
          res.end("api error");
        }
      });
    },
  };
}

/** Absolute link-preview image URLs need the production origin, known at build. */
function siteUrl(): Plugin {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return {
    name: "atlas:site-url",
    transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", host ? `https://${host}` : ""),
  };
}

/**
 * A link straight into a match (a room, a party, /play) asks for the match's
 * files while the first script is still arriving, not after it.
 */
function matchPreload(): Plugin {
  return {
    name: "atlas:match-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        const chunks = Object.values(bundle ?? {}).filter((c) => c.type === "chunk");
        const match = chunks.find((c) => c.facadeModuleId?.endsWith("/match-app.tsx"));
        if (!match) throw new Error("no match-app chunk to preload");
        const mono = chunks.find((c) => c.facadeModuleId?.includes("/mono.css"));
        if (!mono) throw new Error("no Mono stylesheet chunk to preload");
        const files = [match.fileName, ...match.imports].filter((file) => !html.includes(file));
        return [
          {
            tag: "script",
            injectTo: "head",
            children: `(function(){function get(f){var l=document.createElement("link");l.rel="modulepreload";l.href="/"+f;document.head.appendChild(l)}if(document.getElementById("boot-paint").textContent.indexOf("#fff")>=0)get(${JSON.stringify(mono.fileName)});if(/^\\/(play|streak|duel\\/.|party\\/.)/.test(location.pathname))${JSON.stringify(files)}.forEach(get)})()`,
          },
        ];
      },
    },
  };
}

// `0.0.0.0:8080` is the live-preview port.
export default defineConfig({
  server: { host: "0.0.0.0", port: 8080, strictPort: true },
  preview: { host: "127.0.0.1", port: 8081, strictPort: true },
  resolve: { tsconfigPaths: true },
  optimizeDeps: { include: ["leaflet"] },
  plugins: [apiDevServer(), siteUrl(), matchPreload(), tailwindcss(), viteReact()],
});
