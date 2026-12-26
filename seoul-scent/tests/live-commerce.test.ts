import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";

test("private short storefronts are issued only for completed hosts", async () => {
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
    db.prepare(`INSERT INTO live_products(source_key,supplier_id,brand,category,name,name_en,retail_price,live_price,shipping_fee,stock_qty,status,created_at,updated_at)
      VALUES('manual:1',1,'Brand','화장품','제품','Product',20000,15000,0,3,'available',?,?)`).run(now, now);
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
    const indexData = await index.json() as any;
    assert.equal(indexData.invite_only, true);
    assert.equal("hosts" in indexData, false);
    assert.equal(indexData.checkout_ready, false);
    assert.equal((await app.request("/live/store")).status, 200);
    assert.equal((await admin("/api/work/admin/live/preview-products", "POST", { product_ids: [1] })).status, 200);
    const avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSAAAAABJRU5ErkJggg==";
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created[0].id}/avatar`, "POST", { data_url: avatar })).status, 200);
    const storeAdminData = await (await admin("/api/work/admin/live/storefronts")).json() as any;
    assert.equal((await app.request(`/api/live/avatar/${storeAdminData.storefronts[0].ref_code}`)).headers.get("content-type"), "image/png");
    assert.match(created[0].public_url, /^\/s\/[A-Za-z0-9_-]{12}$/);
    assert.equal((await app.request(created[0].public_url)).status, 200);
    assert.equal((await app.request(`/live/store/${storeAdminData.storefronts[0].ref_code}`)).status, 404);
    assert.match(created[0].host_url, /^\/live\/host\/[A-Za-z0-9_-]{43}$/);
    assert.equal((await admin("/api/work/admin/live/storefronts/setup", "POST", {})).status, 200);
    assert.equal((db.prepare("SELECT COUNT(*) AS count FROM live_storefronts").get() as any).count, 1);
    const shop = await app.request(created[0].public_url.replace("/s/", "/api/live/store/"));
    assert.equal(shop.status, 200);
    const shopData = await shop.json() as any;
    assert.equal(shopData.checkout_ready, false);
    assert.equal(shopData.preview_products.length, 1);
    assert.equal(shopData.storefront.has_avatar, true);
    const shortBefore = created[0].public_url;
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created[0].id}/rotate-short-link`, "POST", {})).status, 200);
    assert.equal((await app.request(shortBefore)).status, 404);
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

test("bank transfer order stays unpaid until an admin matches the bank transaction", async () => {
  const db = openDb(":memory:");
  try {
    const now = Date.now(), password = "Test-password-123!";
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES('admin@example.com','Admin','admin',?)").run(hashPassword(password));
    db.prepare("INSERT INTO live_host_applicants(email,name,phone,source,status,created_at,updated_at) VALUES('host@example.com','Host','01012345678','test','info_submitted',?,?)").run(now, now);
    db.prepare("INSERT INTO live_suppliers(name,created_at,updated_at) VALUES('Supplier',?,?)").run(now, now);
    db.prepare(`INSERT INTO live_products(source_key,supplier_id,brand,category,name,live_price,shipping_fee,stock_qty,status,created_at,updated_at)
      VALUES('test:bank',1,'Brand','화장품','Test Cream',10000,2500,3,'available',?,?)`).run(now, now);
    const app = createApp(db);
    const login = await app.request("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@example.com", password }) });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const admin = (path: string, method = "GET", body?: object) => app.request(path, { method, headers: { Cookie: cookie, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const created = (await (await admin("/api/work/admin/live/storefronts/setup", "POST", {})).json() as any).created[0];
    const base = created.public_url.replace("/s/", "/api/live/store/");
    const orderBody = { product_id: 1, quantity: 2, recipient_name: "Test Buyer", recipient_phone: "01012345678", recipient_email: "buyer@example.com", postal_code: "12345", address: "Test street", depositor_name: "Test Buyer", agreed: true };
    const place = (body: object) => app.request(`${base}/orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await place(orderBody)).status, 409);
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created.id}/products`, "PUT", { product_ids: [1] })).status, 200);
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created.id}`, "PATCH", { status: "active", commission_rate: 15 })).status, 409);
    assert.equal((await admin("/api/work/admin/live/checkout-settings", "PUT", {
      support_phone: "", shipping_ko: "국내 배송은 주문 후 진행합니다.", shipping_en: "Domestic shipping after order confirmation.", shipping_zh: "订单确认后安排韩国国内配送。",
      returns_ko: "반품과 교환은 고객센터로 문의해 주세요.", returns_en: "Contact support about returns and exchanges.", returns_zh: "退换货请联系客服咨询。",
    })).status, 200);
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created.id}`, "PATCH", { status: "active", commission_rate: 15 })).status, 200);
    assert.equal((await (await app.request("/api/live/stores")).json() as any).checkout_ready, true);
    assert.equal((await place({ ...orderBody, agreed: false })).status, 400);
    const response = await place(orderBody);
    assert.equal(response.status, 201);
    const order = await response.json() as any;
    assert.equal(order.total_amount, 22500);
    assert.equal(order.bank.bank, "우리은행");
    assert.equal(order.bank.account, "1005-003-148711");
    assert.equal((await app.request(order.status_url)).status, 200);
    const receipt = await app.request(`/api/live/orders/${order.order_code}`);
    const receiptData = await receipt.json() as any;
    assert.equal(receiptData.order.payment_status, "pending");
    assert.equal(receiptData.order.depositor_name, "Test Buyer");
    assert.equal(receiptData.order.short_code, created.public_url.split("/").at(-1));
    assert.equal((await place(orderBody)).status, 409); // remaining stock is one
    const rows = await (await admin("/api/work/admin/live/orders")).json() as any;
    assert.equal(rows.orders[0].depositor_name, "Test Buyer");
    assert.equal(rows.orders[0].payment_status, "pending");
    assert.equal(rows.summary.sales, 0);
    const confirm = (body: object) => admin(`/api/work/admin/live/orders/${rows.orders[0].id}/confirm-payment`, "POST", body);
    assert.equal((await app.request(`/api/work/admin/live/orders/${rows.orders[0].id}/confirm-payment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 403);
    assert.equal((await confirm({ confirmed_amount: 19999, depositor_name: "Test Buyer", bank_reference: "BANK-1" })).status, 409);
    assert.equal((await confirm({ confirmed_amount: 22500, depositor_name: "Other", bank_reference: "BANK-1" })).status, 409);
    assert.equal((await confirm({ confirmed_amount: 22500, depositor_name: "Test Buyer", bank_reference: "BANK-1" })).status, 200);
    assert.equal((await confirm({ confirmed_amount: 22500, depositor_name: "Test Buyer", bank_reference: "BANK-1" })).status, 409);
    const paid = await (await app.request(`/api/live/orders/${order.order_code}`)).json() as any;
    assert.equal(paid.order.payment_status, "paid");
    assert.equal(paid.bank, null);
    assert.equal((await (await admin("/api/work/admin/live/orders")).json() as any).summary.sales, 20000);
    const second = await (await place({ ...orderBody, quantity: 1 })).json() as any;
    const secondId = (db.prepare("SELECT id FROM live_orders WHERE order_code=?").get(second.order_code) as any).id;
    assert.equal((await admin(`/api/work/admin/live/orders/${secondId}/confirm-payment`, "POST", { confirmed_amount: 12500, depositor_name: "Test Buyer", bank_reference: "BANK-1" })).status, 409);
    assert.equal((await admin(`/api/work/admin/live/orders/${secondId}/cancel`, "POST", { reason: "Test cancellation" })).status, 200);
    assert.equal((await (await app.request(`/api/live/orders/${second.order_code}`)).json() as any).order.payment_status, "cancelled");
  } finally { db.close(); }
});

test("demo checkout records cart and simulated payment without affecting real sales", async () => {
  const db = openDb(":memory:");
  try {
    const now = Date.now(), password = "Test-password-123!";
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES('admin@example.com','Admin','admin',?)").run(hashPassword(password));
    db.prepare("INSERT INTO live_host_applicants(email,name,phone,source,status,created_at,updated_at) VALUES('host@example.com','Demo Host','01012345678','test','info_submitted',?,?)").run(now, now);
    db.prepare("INSERT INTO live_products(source_key,brand,category,name,retail_price,status,created_at,updated_at) VALUES('demo:1','Brand','화장품','Demo Cream',18000,'review',?,?)").run(now, now);
    const app = createApp(db);
    const login = await app.request("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@example.com", password }) });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const admin = (path: string, method = "GET", body?: object) => app.request(path, { method, headers: { Cookie: cookie, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const created = (await (await admin("/api/work/admin/live/storefronts/setup", "POST", {})).json() as any).created[0];
    assert.equal((await admin("/api/work/admin/live/preview-products", "POST", { product_ids: [1] })).status, 200);
    const short = created.public_url.split("/").at(-1);
    assert.equal((await app.request(`/d/${short}`)).status, 200);
    const catalog = await (await app.request(`/api/live/demo/${short}`)).json() as any;
    assert.equal(catalog.products[0].demo_price, 18000);
    const demoPost = (body: object) => app.request(`/api/live/demo/${short}/orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await demoPost({ items: [{ product_id: 1, quantity: 2 }], agreed: false })).status, 400);
    const orderResponse = await demoPost({ items: [{ product_id: 1, quantity: 2 }], agreed: true });
    assert.equal(orderResponse.status, 201);
    const order = await orderResponse.json() as any;
    assert.equal(order.total_amount, 36000);
    assert.equal((await app.request(order.status_url)).status, 200);
    assert.equal((await (await app.request(`/api/live/demo/orders/${order.order_code}`)).json() as any).order.status, "pending");
    assert.equal((await app.request(`/api/live/demo/orders/${order.order_code}/pay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 200);
    assert.equal((await app.request(`/api/live/demo/orders/${order.order_code}/pay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 409);
    assert.equal((await (await app.request(`/api/live/demo/orders/${order.order_code}`)).json() as any).order.status, "paid");
    assert.equal((await (await admin("/api/work/admin/live/demo-orders")).json() as any).orders.length, 1);
    const real = await (await admin("/api/work/admin/live/orders")).json() as any;
    assert.equal(real.summary.orders, 0);
    assert.equal(real.summary.sales, 0);
  } finally { db.close(); }
});

test("real cart makes one bank order with multiple supplier line items", async () => {
  const db = openDb(":memory:");
  try {
    const now = Date.now(), password = "Test-password-123!";
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES('admin@example.com','Admin','admin',?)").run(hashPassword(password));
    db.prepare("INSERT INTO live_host_applicants(email,name,phone,source,status,created_at,updated_at) VALUES('host@example.com','Host','01012345678','test','info_submitted',?,?)").run(now,now);
    db.prepare("INSERT INTO live_suppliers(name,created_at,updated_at) VALUES('Supplier One',?,?),('Supplier Two',?,?)").run(now,now,now,now);
    const addProduct = db.prepare(`INSERT INTO live_products(source_key,supplier_id,category,name,live_price,shipping_fee,stock_qty,status,created_at,updated_at)
      VALUES(?,?,'화장품',?,?,?,50,'available',?,?)`);
    addProduct.run("cart:1",1,"Cream",10000,2500,now,now);
    addProduct.run("cart:2",1,"Toner",5000,3000,now,now);
    addProduct.run("cart:3",2,"Serum",3000,2000,now,now);
    const app = createApp(db);
    const login = await app.request("/api/login",{ method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"admin@example.com",password}) });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const admin = (path: string,method="GET",body?:object) => app.request(path,{method,headers:{Cookie:cookie,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
    const created = (await (await admin("/api/work/admin/live/storefronts/setup","POST",{})).json() as any).created[0];
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created.id}/products`,"PUT",{product_ids:[1,2,3]})).status,200);
    assert.equal((await admin("/api/work/admin/live/checkout-settings","PUT",{
      support_phone:"01012345678",shipping_ko:"국내 배송은 주문 후 진행합니다.",shipping_en:"Domestic shipping after order confirmation.",shipping_zh:"订单确认后安排韩国国内配送。",
      returns_ko:"반품과 교환은 고객센터로 문의해 주세요.",returns_en:"Contact support about returns and exchanges.",returns_zh:"退换货请联系客服咨询。",
    })).status,200);
    assert.equal((await admin(`/api/work/admin/live/storefronts/${created.id}`,"PATCH",{status:"active",commission_rate:15})).status,200);
    const base = created.public_url.replace("/s/","/api/live/store/");
    const body = { items:[{product_id:1,quantity:2},{product_id:2,quantity:1},{product_id:3,quantity:1}],recipient_name:"Buyer",recipient_phone:"01012345678",recipient_email:"buyer@example.com",postal_code:"12345",address:"Test street",depositor_name:"Buyer",agreed:true };
    const place = (input: object) => app.request(`${base}/orders`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
    assert.equal((await place({...body,items:[body.items[0],body.items[0]]})).status,400);
    const response = await place(body);
    assert.equal(response.status,201);
    const order = await response.json() as any;
    assert.equal(order.total_amount,33000); // products 28000 + max(2500,3000) for supplier 1 + 2000 for supplier 2
    const receipt = await (await app.request(`/api/live/orders/${order.order_code}`)).json() as any;
    assert.equal(receipt.order.items.length,3);
    assert.equal(receipt.order.shipping_fee,5000);
    assert.equal((await (await admin("/api/work/admin/live/orders")).json() as any).orders[0].items_json.includes("Toner"),true);
    const exportResponse = await admin("/api/work/admin/live/orders.xlsx");
    assert.equal(exportResponse.status,200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await exportResponse.arrayBuffer()) as any);
    assert.equal(workbook.worksheets[0].rowCount,4);
    assert.equal(workbook.worksheets[0].getRow(2).getCell(12).value,33000);
    assert.equal(workbook.worksheets[0].getRow(3).getCell(12).value,"");
    const largeCart = await place({ ...body, items: body.items.map((item) => ({ ...item, quantity: 10 })) });
    assert.equal(largeCart.status,201); // A cart may exceed the legacy single-line quantity limit of 20.
    assert.equal((await (await admin("/api/work/admin/live/orders")).json() as any).orders.length,2);
  } finally { db.close(); }
});
