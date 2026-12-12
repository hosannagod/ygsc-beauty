import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";

test("live contract and catalog demo stays admin-only and hides supplier pricing", async () => {
  const db = openDb(":memory:");
  const app = createApp(db);
  const password = "Test-password-123!";
  try {
    for (const role of ["admin", "brand"])
      db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)")
        .run(`${role}@example.com`, role, role, hashPassword(password));
    const login = async (role: string) => {
      const response = await app.request("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `${role}@example.com`, password }) });
      assert.equal(response.status, 200);
      return response.headers.get("set-cookie")!.split(";")[0];
    };
    const admin = await login("admin");
    const brand = await login("brand");
    const get = (path: string, cookie?: string) => app.request(path, { headers: cookie ? { Cookie: cookie } : {} });
    assert.equal((await get("/admin/live/flow-demo/")).status, 302);
    assert.equal((await get("/admin/live/flow-demo/", brand)).status, 403);
    assert.equal((await get("/admin/live/flow-demo/catalog.js", brand)).status, 403);
    const page = await get("/admin/live/flow-demo/", admin);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /INTERACTIVE MOCKUP/);
    assert.match(page.headers.get("content-security-policy") || "", /base-uri 'self'/);
    const contract = await get("/admin/live/flow-demo/contract.html", admin);
    assert.equal(contract.status, 200);
    const contractHtml = await contract.text();
    assert.match(contractHtml, /제품별 변상 기준액/);
    assert.match(contractHtml, /김은총/);
    assert.match(contractHtml, /경기도 화성시 병점구 효행로 1068/);
    assert.match(contractHtml, /주소\(우편번호 포함\)/);
    assert.match(contractHtml, /샘플 수령지\(다른 경우\)/);
    const catalog = await get("/admin/live/flow-demo/catalog.js", admin);
    assert.equal(catalog.status, 200);
    const body = await catalog.text();
    assert.match(body, /window\.__LIVE_FLOW_PRODUCTS__/);
    assert.doesNotMatch(body, /Wholsale Price|Supply Rate|supply_price|wholesale_price/);
    const products = JSON.parse(body.replace(/^window\.__LIVE_FLOW_PRODUCTS__=/, "").replace(/;$/, "")) as { image: string }[];
    assert.equal(products.length, 33);
    assert.equal(new Set(products.map((product) => product.image)).size, 33);
    const script = await get("/admin/live/flow-demo/app.js", admin);
    assert.match(await script.text(), /signature-name/);
    assert.equal((await get("/admin/live/flow-demo/assets/not-a-product.png", admin)).status, 404);
  } finally {
    db.close();
  }
});
