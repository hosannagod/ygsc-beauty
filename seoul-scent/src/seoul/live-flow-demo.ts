import type { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { User } from "./db.js";

type App = Hono<{ Variables: { user: User | null } }>;
const root = join(process.cwd(), "documents", "live-flow-demo");
const types: Record<string, string> = {
  "index.html": "text/html; charset=utf-8",
  "contract.html": "text/html; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "catalog.js": "text/javascript; charset=utf-8",
};

export function registerLiveFlowDemo(app: App) {
  const authorize = (c: any) => {
    const user = c.get("user") as User | null;
    if (!user) return c.redirect("/login");
    if (user.role !== "admin") return c.text("접근 권한이 없습니다.", 403);
    return null;
  };
  const serve = async (c: any, name: string, type: string) => {
    const denied = authorize(c);
    if (denied) return denied;
    try {
      const file = await readFile(join(root, name));
      c.header("Content-Type", type);
      c.header("X-Robots-Tag", "noindex, nofollow");
      c.header("Cache-Control", "private, no-store");
      if (name === "index.html" || name === "contract.html")
        c.header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
      return c.body(file);
    } catch {
      return c.notFound();
    }
  };
  app.get("/admin/live/flow-demo", (c) => authorize(c) || c.redirect("/admin/live/flow-demo/"));
  app.get("/admin/live/flow-demo/", (c) => serve(c, "index.html", types["index.html"]));
  app.get("/admin/live/flow-demo/:file", (c) => {
    const name = c.req.param("file");
    return types[name] && name !== "index.html" ? serve(c, name, types[name]) : c.notFound();
  });
  app.get("/admin/live/flow-demo/assets/:file", (c) => {
    const name = c.req.param("file");
    if (!/^[a-f0-9]{16}\.(png|jpe?g|webp)$/.test(name)) return c.notFound();
    const extension = name.split(".").pop();
    return serve(c, join("assets", name), `image/${extension === "jpg" ? "jpeg" : extension}`);
  });
}
