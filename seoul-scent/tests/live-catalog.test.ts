import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";

test("live catalog imports products once and keeps supplier and sample controls admin-only", async () => {
  const db=openDb(":memory:"), app=createApp(db), password="Test-password-123!";
  for (const role of ["admin","brand"])
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)")
      .run(`${role}@example.com`,role,role,hashPassword(password));
  const login=async (role:string) => {
    const response=await app.request("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:`${role}@example.com`,password})});
    assert.equal(response.status,200);
    return response.headers.get("set-cookie")!.split(";")[0];
  };
  const admin=await login("admin"), brand=await login("brand");
  const req=(path:string,method:string,cookie:string,data?:unknown) => app.request(path,{method,headers:{Cookie:cookie,...(data?{"Content-Type":"application/json"}:{})},body:data?JSON.stringify(data):undefined});
  try {
    assert.equal((await req("/admin/live/products","GET",brand)).status,403);
    assert.equal((await req("/api/work/admin/live/catalog","GET",brand)).status,403);
    const supplier=await req("/api/work/admin/live/suppliers","POST",admin,{name:"Example Supplier",contact_name:"Contact",representative_name:"Representative",website:"https://example.com"});
    assert.equal(supplier.status,200);
    const supplierId=Number((await supplier.json() as any).id);
    const supplierList=await req("/api/work/admin/live/catalog","GET",admin);
    assert.equal((await supplierList.json() as any).suppliers[0].representative_name,"Representative");
    const row={source_key:"test:1",source_label:"Test workbook · row 1",brand:"Example Brand",name:"Example Cream",retail_price:30000,supply_price:10000,status:"review"};
    const importProducts=()=>req("/api/work/admin/live/products/import","POST",admin,{rows:[row]});
    assert.deepEqual(await (await importProducts()).json(),{added:1,skipped:0});
    assert.deepEqual(await (await importProducts()).json(),{added:0,skipped:1});
    assert.deepEqual(await (await req("/api/work/admin/live/products/import","POST",admin,{rows:[{...row,source_key:"brand-supply:VANCOR:5"}]})).json(),{added:1,skipped:0});
    const assignment={source_group:"brand-supply",supplier_id:supplierId,expected_count:1};
    assert.deepEqual(await (await req("/api/work/admin/live/products/assign-source-supplier","POST",admin,assignment)).json(),{count:1,applied:false});
    assert.deepEqual(await (await req("/api/work/admin/live/products/assign-source-supplier","POST",admin,{...assignment,dry_run:false})).json(),{count:1,applied:true});
    const catalog=await req("/api/work/admin/live/catalog","GET",admin);
    assert.equal(catalog.status,200);
    const data=await catalog.json() as any;
    assert.equal(data.products.length,2);
    assert.equal(data.products[0].supply_price,10000);
    assert.equal(data.products[0].supplier_id,supplierId);
    const productId=data.products.find((x:any)=>x.source_key==="test:1").id;
    const edited=await req(`/api/work/admin/live/products/${productId}`,"PATCH",admin,{...row,supplier_id:supplierId,status:"available"});
    assert.equal(edited.status,200);
    db.prepare("INSERT INTO live_host_applicants(email,name,phone,source,status,created_at,updated_at) VALUES(?,?,?,'web','info_submitted',?,?)")
      .run("host@example.com","Test Host","01000000000",Date.now(),Date.now());
    db.prepare("INSERT INTO live_host_applicants(email,name,phone,source,status,created_at,updated_at) VALUES(?,?,?,'web','info_requested',?,?)")
      .run("waiting@example.com","Waiting Host","01000000001",Date.now(),Date.now());
    const hostId=(db.prepare("SELECT id FROM live_host_applicants WHERE email='host@example.com'").get() as any).id;
    const sampleList=await req("/api/work/admin/live/samples","GET",admin);
    assert.deepEqual((await sampleList.json() as any).hosts.map((host:any)=>host.id),[hostId]);
    assert.equal((await req(`/api/work/admin/live/samples/${hostId}`,"PUT",brand,{product_ids:[productId]})).status,403);
    assert.equal((await req(`/api/work/admin/live/samples/${hostId}`,"PUT",admin,{product_ids:[productId]})).status,200);
    assert.equal((db.prepare("SELECT COUNT(*) AS count FROM live_sample_assignments").get() as any).count,1);
    assert.equal((await req("/api/work/admin/live/products/bulk","POST",admin,{ids:[productId],status:"inactive"})).status,200);
    assert.equal((await req(`/api/work/admin/live/samples/${hostId}`,"PUT",admin,{product_ids:[productId]})).status,409);
  } finally {db.close();}
});
