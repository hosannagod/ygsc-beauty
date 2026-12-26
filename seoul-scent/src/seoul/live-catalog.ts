import type { Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { openDb, User } from "./db.js";

type DB = ReturnType<typeof openDb>;
type App = Hono<{ Variables: { user: User | null } }>;
const trim = (value: unknown, max = 300) => typeof value === "string" ? value.trim().slice(0, max) : "";
const positiveId = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const money = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).replace(/[₩,\s]/g, "");
  if (!/^\d+$/.test(raw)) throw new Error("가격은 0 이상의 원 단위 숫자로 입력해 주세요.");
  const amount = Number(raw);
  if (!Number.isSafeInteger(amount) || amount > 1_000_000_000) throw new Error("가격 범위를 확인해 주세요.");
  return amount;
};
const stock = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const quantity = Number(value);
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 10_000_000) throw new Error("재고 수량을 확인해 주세요.");
  return quantity;
};
const url = (value: unknown) => {
  const link = trim(value, 1000);
  if (!link) return "";
  try { const parsed = new URL(link); if (["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password) return parsed.href; }
  catch {}
  throw new Error("상품 링크는 http 또는 https 주소로 입력해 주세요.");
};
const json = async (c: any) => {
  const data = await c.req.json().catch(() => null);
  return data && typeof data === "object" && !Array.isArray(data) ? data : null;
};
const fail = (c: any, message: string, code = 400) => c.json({ error: message }, code);
const admin = (c: any) => c.get("user")?.role === "admin";
const esc = (value: string) => value.replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]!);

export function initializeLiveCatalog(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS live_suppliers (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    contact_name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    representative_name TEXT NOT NULL DEFAULT '', contact_title TEXT NOT NULL DEFAULT '',
    landline TEXT NOT NULL DEFAULT '', fax TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'review' CHECK(status IN ('review','active','inactive')),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS live_products (
    id INTEGER PRIMARY KEY, source_key TEXT NOT NULL UNIQUE, source_label TEXT NOT NULL DEFAULT '',
    supplier_id INTEGER REFERENCES live_suppliers(id), brand TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '',
    barcode TEXT NOT NULL DEFAULT '', volume TEXT NOT NULL DEFAULT '',
    retail_price INTEGER, lowest_price INTEGER, supply_price INTEGER, stock_qty INTEGER,
    product_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'review' CHECK(status IN ('review','available','inactive')),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS live_products_brand ON live_products(brand,status);
  CREATE INDEX IF NOT EXISTS live_products_supplier ON live_products(supplier_id);
  CREATE TABLE IF NOT EXISTS live_sample_assignments (
    applicant_id INTEGER NOT NULL REFERENCES live_host_applicants(id),
    product_id INTEGER NOT NULL REFERENCES live_products(id),
    status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','shipped','received')),
    updated_at INTEGER NOT NULL, PRIMARY KEY(applicant_id,product_id)
  );`);
  const supplierColumns = new Set((db.prepare("PRAGMA table_info(live_suppliers)").all() as {name:string}[]).map((column)=>column.name));
  for (const column of ["representative_name","contact_title","landline","fax","website","address"])
    if (!supplierColumns.has(column)) db.exec(`ALTER TABLE live_suppliers ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
}

function page(tab: string) {
  const title = tab === "suppliers" ? "공급사" : tab === "samples" ? "샘플 배정" : "공급제품";
  const tabs = [["/admin/live", "호스트"], ["/admin/live/suppliers", "공급사"], ["/admin/live/products", "공급제품"], ["/admin/live/samples", "샘플 배정"], ["/admin/live/contracts", "계약 관리"], ["/admin/live/sample-requests", "샘플 신청"], ["/admin/live/storefronts", "판매 채널"], ["/admin/live/sessions", "방송 기록"], ["/admin/live/orders", "주문·정산"]];
  return `<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Seoul Scent</title><link rel="stylesheet" href="/assets/live-desk.css"><link rel="stylesheet" href="/assets/live-catalog.css"><script src="/assets/live-catalog.js" defer></script></head><body data-catalog-tab="${esc(tab)}"><div class="live-admin"><aside class="live-sidebar"><a class="live-logo" href="/dashboard">SEOUL SCENT<small>ADMIN WORKSPACE</small></a><nav><a href="/dashboard">◈ &nbsp; 대시보드</a><a href="/campaigns">▤ &nbsp; 캠페인 관리</a><a href="/admin/users">♧ &nbsp; 인플루언서·등급관리</a><a class="active" href="/admin/live">◉ &nbsp; 라이브커머스</a></nav></aside><main class="live-admin-main"><div class="live-admin-top"><span>운영사 워크스페이스 / LIVE DESK</span><a href="/dashboard">대시보드로 돌아가기 ↗</a></div><div class="live-admin-heading"><div><div class="live-eyebrow">SEOUL SCENT · LIVE COMMERCE</div><h1>${title}</h1><p>${tab === "suppliers" ? "공급처와 담당자 정보를 관리합니다." : tab === "samples" ? "정보 입력을 마친 호스트에게 초기 20개 제품을 배정합니다." : "브랜드와 가격, 공급처를 확인하고 제품을 관리합니다."}</p></div></div><nav class="live-catalog-tabs" aria-label="라이브커머스 관리 메뉴">${tabs.map(([href,label])=>`<a href="${href}" class="${href.endsWith('/'+tab)?'active':''}">${label}</a>`).join("")}</nav><div id="catalog-root"></div><p id="catalog-message" role="status"></p></main></div></body></html>`;
}

export function registerLiveCatalog(app: App, db: DB) {
  for (const tab of ["suppliers", "products", "samples"])
    app.get(`/admin/live/${tab}`, (c) => admin(c) ? c.html(page(tab)) : c.get("user") ? fail(c,"접근 권한이 없습니다.",403) : c.redirect("/login"));
  app.get("/api/work/admin/live/catalog", (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    return c.json({
      suppliers: db.prepare("SELECT * FROM live_suppliers ORDER BY name COLLATE NOCASE,id").all(),
      products: db.prepare(`SELECT p.*,s.name AS supplier_name,
        (SELECT COUNT(*) FROM live_sample_assignments a WHERE a.product_id=p.id) AS assigned_count
        FROM live_products p LEFT JOIN live_suppliers s ON s.id=p.supplier_id ORDER BY p.id DESC`).all(),
    });
  });
  app.post("/api/work/admin/live/suppliers", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const b=await json(c), name=trim(b?.name,120);
    if (!name) return fail(c,"공급사명을 입력해 주세요.");
    const now=Date.now();
    try {
      const result=db.prepare(`INSERT INTO live_suppliers(name,contact_name,representative_name,contact_title,email,phone,landline,fax,website,address,notes,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(name,trim(b?.contact_name,100),trim(b?.representative_name,100),trim(b?.contact_title,120),trim(b?.email,254),trim(b?.phone,50),trim(b?.landline,50),trim(b?.fax,50),url(b?.website),trim(b?.address,300),trim(b?.notes,1000),now,now);
      return c.json({success:true,id:result.lastInsertRowid});
    } catch { return fail(c,"이미 등록된 공급사명이거나 저장할 수 없습니다.",409); }
  });
  app.patch("/api/work/admin/live/suppliers/:id", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const id=positiveId(c.req.param("id")), b=await json(c), name=trim(b?.name,120), status=trim(b?.status,20);
    if (!id || !name || !["review","active","inactive"].includes(status)) return fail(c,"공급사 정보를 확인해 주세요.");
    try {
      const result=db.prepare(`UPDATE live_suppliers SET name=?,contact_name=?,representative_name=?,contact_title=?,email=?,phone=?,landline=?,fax=?,website=?,address=?,notes=?,status=?,updated_at=? WHERE id=?`)
        .run(name,trim(b?.contact_name,100),trim(b?.representative_name,100),trim(b?.contact_title,120),trim(b?.email,254),trim(b?.phone,50),trim(b?.landline,50),trim(b?.fax,50),url(b?.website),trim(b?.address,300),trim(b?.notes,1000),status,Date.now(),id);
      return result.changes ? c.json({success:true}) : fail(c,"공급사를 찾을 수 없습니다.",404);
    } catch { return fail(c,"중복된 공급사명이거나 저장할 수 없습니다.",409); }
  });
  const productInput = (b: any) => {
    const name=trim(b?.name,250), status=trim(b?.status,20) || "review";
    if (!name || !["review","available","inactive"].includes(status)) throw new Error("제품명과 상태를 확인해 주세요.");
    const supplierId=b?.supplier_id === null || b?.supplier_id === "" || b?.supplier_id === undefined ? null : positiveId(b.supplier_id);
    if (supplierId === 0 || (supplierId && !db.prepare("SELECT 1 FROM live_suppliers WHERE id=?").get(supplierId))) throw new Error("공급사를 확인해 주세요.");
    const options = trim(b?.options_text,2000).split(/\r?\n/).map((option) => option.trim()).filter(Boolean);
    if (options.length > 20 || options.some((option) => option.length > 100) || new Set(options).size !== options.length)
      throw new Error("옵션은 중복 없이 20개 이하로 입력해 주세요.");
    return { name,status,supplierId,brand:trim(b?.brand,120),category:trim(b?.category,80),nameEn:trim(b?.name_en,250),nameZh:trim(b?.name_zh,250),descriptionEn:trim(b?.description_en,2000),descriptionZh:trim(b?.description_zh,2000),optionsJson:JSON.stringify(options),barcode:trim(b?.barcode,60),volume:trim(b?.volume,80),retail:money(b?.retail_price),livePrice:money(b?.live_price),shippingFee:money(b?.shipping_fee),lowest:money(b?.lowest_price),supply:money(b?.supply_price),stockQty:stock(b?.stock_qty),productUrl:url(b?.product_url),sourceKey:trim(b?.source_key,300),sourceLabel:trim(b?.source_label,180) };
  };
  app.post("/api/work/admin/live/products", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const b=await json(c); let p: ReturnType<typeof productInput>;
    try {p=productInput(b);} catch(e) {return fail(c,(e as Error).message);}
    const now=Date.now();
    try {
      const result=db.prepare(`INSERT INTO live_products(source_key,source_label,supplier_id,brand,category,name,name_en,name_zh,description_en,description_zh,options_json,barcode,volume,retail_price,live_price,shipping_fee,lowest_price,supply_price,stock_qty,product_url,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(p.sourceKey || `manual:${randomUUID()}`,p.sourceLabel || "수동 등록",p.supplierId,p.brand,p.category,p.name,p.nameEn,p.nameZh,p.descriptionEn,p.descriptionZh,p.optionsJson,p.barcode,p.volume,p.retail,p.livePrice,p.shippingFee,p.lowest,p.supply,p.stockQty,p.productUrl,p.status,now,now);
      return c.json({success:true,id:result.lastInsertRowid});
    } catch {return fail(c,"이미 등록된 원본 제품이거나 저장할 수 없습니다.",409);}
  });
  app.patch("/api/work/admin/live/products/:id", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const id=positiveId(c.req.param("id")), b=await json(c); let p: ReturnType<typeof productInput>;
    try {p=productInput(b);} catch(e) {return fail(c,(e as Error).message);}
    if (!id) return fail(c,"제품을 확인해 주세요.");
    const result=db.prepare(`UPDATE live_products SET supplier_id=?,brand=?,category=?,name=?,name_en=?,name_zh=?,description_en=?,description_zh=?,options_json=?,barcode=?,volume=?,retail_price=?,live_price=?,shipping_fee=?,lowest_price=?,supply_price=?,stock_qty=?,product_url=?,status=?,updated_at=? WHERE id=?`)
      .run(p.supplierId,p.brand,p.category,p.name,p.nameEn,p.nameZh,p.descriptionEn,p.descriptionZh,p.optionsJson,p.barcode,p.volume,p.retail,p.livePrice,p.shippingFee,p.lowest,p.supply,p.stockQty,p.productUrl,p.status,Date.now(),id);
    return result.changes ? c.json({success:true}) : fail(c,"제품을 찾을 수 없습니다.",404);
  });
  app.post("/api/work/admin/live/products/bulk", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const b=await json(c), ids=Array.isArray(b?.ids) ? b.ids.map(positiveId) : [], status=trim(b?.status,20);
    if (!ids.length || ids.length>500 || ids.some((id:number)=>!id) || new Set(ids).size!==ids.length || !["review","available","inactive"].includes(status))
      return fail(c,"제품 선택과 변경할 상태를 확인해 주세요.");
    const now=Date.now();
    const changed=db.transaction(() => {
      let count=0; const update=db.prepare("UPDATE live_products SET status=?,updated_at=? WHERE id=?");
      for (const id of ids) count+=update.run(status,now,id).changes;
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_product_bulk_status',?,?)")
        .run(c.get("user")!.id,JSON.stringify({status,count}),now);
      return count;
    })();
    return c.json({success:true,changed});
  });
  app.post("/api/work/admin/live/products/assign-source-supplier", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const b=await json(c), group=trim(b?.source_group,40), supplierId=positiveId(b?.supplier_id), expected=Number(b?.expected_count);
    if (!["brand-supply","proposal-2026-11-27","groupbuy"].includes(group) || !supplierId || !Number.isSafeInteger(expected) || expected<1)
      return fail(c,"원본 그룹, 공급사, 예상 제품 수를 확인해 주세요.");
    if (!db.prepare("SELECT 1 FROM live_suppliers WHERE id=?").get(supplierId)) return fail(c,"공급사를 찾을 수 없습니다.",404);
    const prefix=`${group}:`;
    const count=(db.prepare("SELECT COUNT(*) AS count FROM live_products WHERE substr(source_key,1,?)=? AND supplier_id IS NULL").get(prefix.length,prefix) as {count:number}).count;
    if (count!==expected) return fail(c,`미연결 제품 ${count}개와 예상 ${expected}개가 다릅니다.`,409);
    if (b?.dry_run!==false) return c.json({count,applied:false});
    const now=Date.now();
    const changed=db.transaction(() => {
      const result=db.prepare("UPDATE live_products SET supplier_id=?,updated_at=? WHERE substr(source_key,1,?)=? AND supplier_id IS NULL")
        .run(supplierId,now,prefix.length,prefix);
      if (result.changes!==expected) throw new Error("제품 수가 변경됐습니다. 다시 확인해 주세요.");
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_product_assign_supplier',?,?)")
        .run(c.get("user")!.id,JSON.stringify({source_group:group,supplier_id:supplierId,count:result.changes}),now);
      return result.changes;
    })();
    return c.json({count:changed,applied:true});
  });
  app.post("/api/work/admin/live/products/import", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const b=await json(c);
    if (!Array.isArray(b?.rows) || b.rows.length<1 || b.rows.length>500) return fail(c,"1~500개의 제품 행을 전달해 주세요.");
    const now=Date.now(); let added=0,skipped=0;
    try {
      db.transaction(() => {
        const insert=db.prepare(`INSERT OR IGNORE INTO live_products(source_key,source_label,supplier_id,brand,category,name,name_en,barcode,volume,retail_price,lowest_price,supply_price,stock_qty,product_url,status,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const raw of b.rows) {
          const p=productInput(raw);
          if (!p.sourceKey || !p.sourceLabel) throw new Error("원본 파일·행 정보가 없습니다.");
          const result=insert.run(p.sourceKey,p.sourceLabel,p.supplierId,p.brand,p.category,p.name,p.nameEn,p.barcode,p.volume,p.retail,p.lowest,p.supply,p.stockQty,p.productUrl,p.status,now,now);
          result.changes ? added++ : skipped++;
        }
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_product_import',?,?)")
          .run(c.get("user")!.id,JSON.stringify({added,skipped}),now);
      })();
      return c.json({added,skipped});
    } catch(e) {return fail(c,e instanceof Error?e.message:"제품을 가져오지 못했습니다.");}
  });
  app.get("/api/work/admin/live/samples", (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    return c.json({
      hosts: db.prepare("SELECT a.id,a.name,a.email,a.legal_name,a.status,CASE WHEN EXISTS(SELECT 1 FROM live_host_contracts ct WHERE ct.applicant_id=a.id AND ct.signed_at>0 AND ct.terms_version='live-host-2026-12-v1') THEN 20 ELSE 10 END AS sample_limit FROM live_host_applicants a WHERE a.status='info_submitted' ORDER BY a.name COLLATE NOCASE").all(),
      assignments: db.prepare(`SELECT a.applicant_id,a.product_id,a.status,a.updated_at FROM live_sample_assignments a
        JOIN live_host_applicants h ON h.id=a.applicant_id WHERE h.status='info_submitted' ORDER BY a.applicant_id,a.product_id`).all(),
    });
  });
  app.put("/api/work/admin/live/samples/:id", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const hostId=positiveId(c.req.param("id")), b=await json(c);
    if (!hostId || !Array.isArray(b?.product_ids) || b.product_ids.length>20 || b.product_ids.some((x: unknown) => !positiveId(x))) return fail(c,"호스트와 제품 20개 이하를 확인해 주세요.");
    const ids=[...new Set(b.product_ids.map(positiveId))];
    if (ids.length!==b.product_ids.length) return fail(c,"중복 제품을 제거해 주세요.");
    const host=db.prepare("SELECT status FROM live_host_applicants WHERE id=?").get(hostId) as {status:string}|undefined;
    if (host?.status!=="info_submitted") return fail(c,"정보 입력이 완료된 호스트만 배정할 수 있습니다.",409);
    const legacy=db.prepare("SELECT 1 FROM live_host_contracts WHERE applicant_id=? AND signed_at>0 AND terms_version='live-host-2026-12-v1'").get(hostId);
    if(ids.length>(legacy?20:10)) return fail(c,`이 호스트의 샘플 지원은 ${legacy?20:10}개까지입니다.`);
    const now=Date.now();
    try {
      db.transaction(() => {
        const existing=db.prepare("SELECT product_id,status FROM live_sample_assignments WHERE applicant_id=?").all(hostId) as {product_id:number;status:string}[];
        if (existing.some((x)=>x.status!=="planned" && !ids.includes(x.product_id))) throw new Error("출고된 제품은 배정에서 제거할 수 없습니다.");
        const valid=db.prepare(`SELECT COUNT(*) AS count FROM live_products WHERE status='available' AND id IN (${ids.map(()=>"?").join(",") || "NULL"})`).get(...ids) as {count:number};
        if (valid.count!==ids.length) throw new Error("공급 가능 상태인 제품만 배정할 수 있습니다.");
        for (const x of existing) if (!ids.includes(x.product_id)) db.prepare("DELETE FROM live_sample_assignments WHERE applicant_id=? AND product_id=?").run(hostId,x.product_id);
        const insert=db.prepare("INSERT OR IGNORE INTO live_sample_assignments(applicant_id,product_id,updated_at) VALUES(?,?,?)");
        for (const productId of ids) insert.run(hostId,productId,now);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_sample_assign',?,?)")
          .run(c.get("user")!.id,JSON.stringify({hostId,count:ids.length}),now);
      })();
      return c.json({success:true,count:ids.length});
    } catch(e) {return fail(c,e instanceof Error?e.message:"배정에 실패했습니다.",409);}
  });
  app.patch("/api/work/admin/live/samples/:id/:productId", async (c) => {
    if (!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const b=await json(c), status=trim(b?.status,20), id=positiveId(c.req.param("id")), productId=positiveId(c.req.param("productId"));
    if (!id || !productId || !["planned","shipped","received"].includes(status)) return fail(c,"샘플 상태를 확인해 주세요.");
    const result=db.prepare("UPDATE live_sample_assignments SET status=?,updated_at=? WHERE applicant_id=? AND product_id=?")
      .run(status,Date.now(),id,productId);
    return result.changes ? c.json({success:true}) : fail(c,"배정된 제품을 찾을 수 없습니다.",404);
  });
}
