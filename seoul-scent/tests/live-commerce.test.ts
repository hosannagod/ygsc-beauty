import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";

test("live storefronts are issued only for completed hosts and keep checkout closed until PG setup", async () => {
  const db = openDb(":memory:");
  try {
    const password = "Test-password-123!", now = Date.now();
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES('admin@example.com','Admin','admin',?)").run(hashPassword(password));
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES('creator@example.com','Creator','influencer',?)").run(hashPassword(password));
    const insertHost = db.prepare(`INSERT INTO live_host_applicants(email,name,phone,source,status,created_at,updated_at)
      VALUES(?,?,?,'test',?,?,?)`);
    insertHost.run("ready@example.com", "Ready Host", "01012345678", "info_submitted", now, now);
    insertHost.run("new@example.com", "New Host", "01012345678", "new", now, now);
    db.prepare("INSERT INTO live_suppliers(name,created_at,updated_at) VALUES('Supplier',?,?)").run(now, now);
    db.prepare(`INSERT INTO live_products(source_key,supplier_id,brand,category,name,name_en,retail_price,live_price,status,created_at,updated_at)
      VALUES('manual:1',1,'Brand','화장품','제품','Product',20000,15000,'available',?,?)`).run(now, now);
    const app = createApp(db);
    const login = await app.request("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@example.com", password }) });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const admin = (path: string, method = "GET", body?: object) => app.request(path, { method, headers: { Cookie: cookie, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    assert.equal((await app.request("/api/work/admin/live/storefronts")).status, 403);
    const setup = await admin("/api/work/admin/live/storefronts/setup", "POST", {});
    assert.equal(setup.status, 200);
    const created = (await setup.json() as any).created;
    assert.equal(created.length, 1);
    const index = await app.request("/api/live/stores");
    assert.equal(index.status, 200);
    assert.equal((await index.json() as any).hosts[0].ref_code.length, 16);
    assert.equal((await app.request("/live/store")).status, 200);
    assert.equal((await admin("/api/work/admin/live/preview-products", "POST", { product_ids: [1] })).status, 200);
    const avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSAAAAABJRU5ErkJggg==";
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created[0].id}/avatar`, "POST", { data_url: avatar })).status, 200);
    assert.equal((await app.request(`/api/live/avatar/${created[0].public_url.split("/").at(-1)}`)).headers.get("content-type"), "image/png");
    assert.match(created[0].public_url, /^\/live\/store\/[A-Za-z0-9_-]{16}$/);
    assert.match(created[0].host_url, /^\/live\/host\/[A-Za-z0-9_-]{43}$/);
    assert.equal((await admin("/api/work/admin/live/storefronts/setup", "POST", {})).status, 200);
    assert.equal((db.prepare("SELECT COUNT(*) AS count FROM live_storefronts").get() as any).count, 1);
    const shop = await app.request(created[0].public_url.replace("/live/store/", "/api/live/store/"));
    assert.equal(shop.status, 200);
    const shopData = await shop.json() as any;
    assert.equal(shopData.checkout_ready, false);
    assert.equal(shopData.preview_products.length, 1);
    assert.equal(shopData.storefront.has_avatar, true);
    const host = await app.request(created[0].host_url.replace("/live/host/", "/api/live/host/"));
    assert.equal(host.status, 200);
    assert.equal((await host.json() as any).host.name, "Ready Host");
    const hostApi = created[0].host_url.replace("/live/host/", "/api/live/host/");
    const hostPhoto = (consent: boolean) => app.request(`${hostApi}/avatar`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data_url: avatar, consent }),
    });
    assert.equal((await hostPhoto(false)).status, 400);
    assert.equal((await hostPhoto(true)).status, 200);
    const hostAction = (action: string) => app.request(`${hostApi}/sessions/${action}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    assert.equal((await app.request("/api/work/admin/live/sessions")).status, 403);
    assert.equal((await hostAction("start")).status, 200);
    assert.equal((await hostAction("start")).status, 409);
    const activeSessions = await admin("/api/work/admin/live/sessions");
    assert.equal((await activeSessions.json() as any).active_count.count, 1);
    assert.equal((await hostAction("stop")).status, 200);
    assert.equal((await hostAction("stop")).status, 409);
    const finished = (await (await admin("/api/work/admin/live/sessions")).json() as any).sessions[0];
    assert.ok(finished.ended_at >= finished.started_at);
    assert.equal((await (await app.request(hostApi)).json() as any).sessions.length, 1);
    assert.equal((await hostAction("start")).status, 200);
    const second = (await (await admin("/api/work/admin/live/sessions")).json() as any).sessions[0];
    assert.equal((await admin(`/api/work/admin/live/sessions/${second.id}/stop`, "POST", {})).status, 200);
    assert.equal((await admin(`/api/work/admin/live/sessions/${second.id}/stop`, "POST", {})).status, 409);
    const adminEnded = (await (await admin("/api/work/admin/live/sessions")).json() as any).sessions[0];
    assert.equal(adminEnded.ended_source, "admin");
    assert.equal((await admin("/api/work/admin/live/sessions.xlsx")).status, 200);
    assert.equal((await app.request("/api/work/admin/live/sessions.xlsx")).status, 403);
    assert.equal((await app.request("/api/live/host/" + "a".repeat(43))).status, 404);
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created[0].id}`, "PATCH", { status: "active", commission_rate: 15 })).status, 409);
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created[0].id}/products`, "PUT", { product_ids: [1] })).status, 200);
    const rotated = await admin(`/api/work/admin/live/storefronts/${created[0].id}/rotate-host-link`, "POST", {});
    assert.equal(rotated.status, 200);
    assert.equal((await app.request(created[0].host_url.replace("/live/host/", "/api/live/host/"))).status, 404);
    assert.equal((await hostAction("start")).status, 404);
    const orderCode = "ORDER-TEST-1";
    db.prepare(`INSERT INTO live_orders(order_code,storefront_id,product_id,product_name,quantity,unit_price,total_amount,commission_bps,recipient_name,recipient_phone,postal_code,address,payment_status,created_at,updated_at)
      VALUES(?,1,1,'Product',1,15000,15000,1500,'Buyer','01000000000','12345','Test Street','paid',?,?)`).run(orderCode, now, now);
    const order = db.prepare("SELECT id FROM live_orders WHERE order_code=?").get(orderCode) as any;
    assert.equal((await admin(`/api/work/admin/live/orders/${order.id}/settle`, "POST", { reference: "BANK-123" })).status, 409);
    assert.equal((await admin(`/api/work/admin/live/orders/${order.id}/shipping`, "PATCH", { status: "shipped", carrier: "Test Courier", tracking_number: "TRK123" })).status, 200);
    assert.equal((await admin(`/api/work/admin/live/orders/${order.id}/settle`, "POST", { reference: "BANK-123" })).status, 200);
    assert.equal((await admin("/api/work/admin/live/orders.xlsx")).status, 200);
    assert.equal((await app.request("/api/work/admin/live/orders.xlsx")).status, 403);
  } finally { db.close(); }
});
