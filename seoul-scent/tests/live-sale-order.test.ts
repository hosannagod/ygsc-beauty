import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {openDb,hashPassword} from '../src/seoul/db.js';
import {createApp} from '../src/seoul/app.js';
test('brand-direct host orders use server tier prices, validate bank name and export separate paid supplier lines',async()=>{
 const db=openDb(':memory:');const app=createApp(db);const now=Date.now();
 try{
  db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES('admin@test.com','Admin','admin',?)").run(hashPassword('Test-pass-123!'));
  const login=await app.request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@test.com',password:'Test-pass-123!'})});
  const cookie=login.headers.get('set-cookie')!.split(';')[0];
  const call=(path:string,body?:any,method='POST',asAdmin=true)=>app.request(path,{method,headers:{'Content-Type':'application/json',...(asAdmin?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
  db.prepare("INSERT INTO live_host_applicants(id,email,name,phone,status,source,created_at,updated_at) VALUES(1,'host@test.com','Test Host','01012345678','info_submitted','test',?,?)").run(now,now);
  db.prepare("INSERT INTO live_storefronts(id,applicant_id,ref_code,short_code,host_token_hash,status,created_at,updated_at) VALUES(1,1,'hostref','abcdefgh1234','hash','active',?,?)").run(now,now);
  for(const [id,name]of [[1,'LUREN'],[2,'RORECO'],[3,'AELURI']] as const)db.prepare('INSERT INTO live_suppliers(id,name,created_at,updated_at) VALUES(?,?,?,?)').run(id,name,now,now);
  const tiers=[{min_qty:1,unit_price:28050},{min_qty:3,unit_price:26400},{min_qty:4,unit_price:24750},{min_qty:5,unit_price:23100}];
  for(const [id,name,price] of [[1,'Renew Active',28050],[2,'EXOIN',16900],[3,'Clarity Duo',50050]] as const){
   db.prepare(`INSERT INTO live_products(id,source_key,supplier_id,name,name_en,brand,status,live_price,shipping_fee,stock_qty,brand_direct,quantity_tiers_json,created_at,updated_at) VALUES(?,?,?,?,?,?,'available',?,0,NULL,1,?,?,?)`).run(id,'sale:'+id,id,name,name,name,price,id===1?JSON.stringify(tiers):'[]',now,now);
   db.prepare('INSERT INTO live_storefront_products(storefront_id,product_id) VALUES(1,?)').run(id);
  }
  const body={items:[{product_id:1,quantity:5},{product_id:2,quantity:1},{product_id:3,quantity:1}],buyer_name:'Buyer',recipient_name:'Recipient',depositor_name:'Buyer',recipient_phone:'01012345678',recipient_email:'buyer@example.com',postal_code:'12345',address:'Test address',shipping_consent:true,agreed:true};
  assert.equal((await call('/api/live/store/abcdefgh1234/orders',{...body,recipient_email:''},'POST',false)).status,400);
  assert.equal((await call('/api/live/store/abcdefgh1234/orders',{...body,depositor_name:'Someone else'},'POST',false)).status,400);
  assert.equal((await call('/api/live/store/abcdefgh1234/orders',{...body,shipping_consent:false},'POST',false)).status,400);
  const response=await call('/api/live/store/abcdefgh1234/orders',{...body,total_amount:1,unit_price:1},'POST',false);assert.equal(response.status,201);
  const result=await response.json() as any;assert.equal(result.total_amount,182450);
  const order=db.prepare('SELECT * FROM live_orders').get() as any;assert.equal(order.storefront_id,1);assert.equal(order.buyer_name,'Buyer');assert.equal(order.payment_status,'pending');
  const items=db.prepare('SELECT * FROM live_order_items ORDER BY product_id').all() as any[];assert.equal(items[0].unit_price,23100);
  const listPath='/api/work/admin/live/shipping-list?supplier_id=1';
  assert.equal((await call(listPath,undefined,'GET',false)).status,403);
  assert.equal((await call('/api/work/admin/live/shipping-list?supplier_id=99999',undefined,'GET')).status,404);
  assert.equal((await (await call(listPath,undefined,'GET')).json() as any).rows.length,0);
  const shipPath=`/api/work/admin/live/orders/${order.id}/items/${items[0].id}/shipping`;
  const shipping={status:'shipped',carrier:'CJ',tracking_number:'123456789'};
  assert.equal((await call(shipPath,shipping,'PATCH')).status,409);
  const payment={confirmed_amount:182450,depositor_name:'Buyer',bank_reference:'LOCAL-TEST-1'};
  assert.equal((await call(`/api/work/admin/live/orders/${order.id}/confirm-payment`,{...payment,confirmed_amount:1})).status,409);
  assert.equal((await call(`/api/work/admin/live/orders/${order.id}/confirm-payment`,payment)).status,200);
  assert.equal((await call(shipPath,shipping,'PATCH',false)).status,403);
  assert.equal((await call(shipPath,shipping,'PATCH')).status,200);
  assert.equal((db.prepare('SELECT fulfillment_status FROM live_orders WHERE id=?').get(order.id) as any).fulfillment_status,'preparing');
  const exported=await call('/api/work/admin/live/orders.xlsx?payment_status=paid&supplier_id=1',undefined,'GET');assert.equal(exported.status,200);
  const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await exported.arrayBuffer()) as any);assert.equal(book.worksheets[0].rowCount,2);
  const shippingPreview=await (await call(listPath,undefined,'GET')).json() as any;
  assert.equal(shippingPreview.supplier.name,'LUREN');
  assert.deepEqual(shippingPreview.summary,{orders:1,items:1,quantity:5});
  assert.equal(shippingPreview.rows[0].product_name,'Renew Active');
  assert.equal(shippingPreview.rows[0].tracking_number,'123456789');
  assert.equal(shippingPreview.rows[0].recipient_name,'Recipient');
  assert.equal('bank_reference' in shippingPreview.rows[0],false);
  assert.equal('recipient_email' in shippingPreview.rows[0],false);
  assert.equal(book.worksheets[0].getRow(2).getCell(5).value,shippingPreview.rows[0].product_name);
  assert.equal(book.worksheets[0].getRow(2).getCell(8).value,shippingPreview.rows[0].item_amount);
  const otherBrand=await (await call('/api/work/admin/live/shipping-list?supplier_id=2',undefined,'GET')).json() as any;
  assert.equal(otherBrand.rows.length,1);assert.equal(otherBrand.rows[0].product_name,'EXOIN');
  const publicData=await (await app.request('/api/live/store/abcdefgh1234')).json() as any;assert.equal(publicData.products.length,3);assert.equal('supply_price' in publicData.products[0],false);
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aSAAAAABJRU5ErkJggg==';
  assert.equal((await call('/api/work/admin/live/products/1/sale-details',{brand_direct:true,quantity_tiers:tiers,image_data_url:png},'PATCH')).status,200);
  assert.equal((await app.request('/api/live/product-image/1')).headers.get('content-type'),'image/png');
  assert.equal((await call('/api/work/admin/live/products/3/sale-details',{brand_direct:true,gallery_product_ids:[1,2]},'PATCH')).status,200);
  const galleryData=await (await app.request('/api/live/store/abcdefgh1234')).json() as any;
  assert.deepEqual(JSON.parse(galleryData.products.find((p:any)=>p.id===3).gallery_product_ids_json),[1,2]);
  assert.equal((await call('/api/work/admin/live/products/3/sale-details',{gallery_product_ids:[999999]},'PATCH')).status,400);
  for(const [quantity,total]of [[1,28050],[2,56100],[3,79200],[4,99000],[5,115500],[6,138600]]){
   const r=await call('/api/live/store/abcdefgh1234/orders',{...body,items:[{product_id:1,quantity}]},'POST',false);assert.equal(r.status,201);assert.equal((await r.json() as any).total_amount,total);
  }
  assert.equal((await (await call(listPath,undefined,'GET')).json() as any).rows.length,1); // six subsequent pending orders stay excluded
  for(const id of [4,5,6,7]){
   db.prepare(`INSERT INTO live_products(id,source_key,supplier_id,name,brand,status,live_price,shipping_fee,brand_direct,bundle_components_json,created_at,updated_at) VALUES(?,?,3,?,'AELURI','available',?,0,1,?,?,?)`).run(id,'ael:'+id,'Aeluri '+id,id===7?71500:31200,id===7?'[4,5,6]':'[]',now,now);
   db.prepare('INSERT INTO live_storefront_products(storefront_id,product_id) VALUES(1,?)').run(id);
  }
  const bundleResponse=await call('/api/live/store/abcdefgh1234/orders',{...body,items:[{product_id:4,quantity:2},{product_id:5,quantity:1},{product_id:6,quantity:1}]},'POST',false);
  assert.equal(bundleResponse.status,201);assert.equal((await bundleResponse.json() as any).total_amount,102700);
  const bundleOrder=db.prepare('SELECT id FROM live_orders ORDER BY id DESC LIMIT 1').get() as any;
  const bundleLines=db.prepare('SELECT product_id,quantity,unit_price FROM live_order_items WHERE order_id=? ORDER BY product_id').all(bundleOrder.id);
  assert.deepEqual(bundleLines.map((line:any)=>({...line})),[{product_id:4,quantity:1,unit_price:31200},{product_id:7,quantity:1,unit_price:71500}]);
 }catch(error){console.error((error as Error).message);throw error;}finally{db.close();}
});
