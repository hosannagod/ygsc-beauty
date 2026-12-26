import type { Hono } from 'hono';
import type { User, openDb } from './db.js';
type DB=ReturnType<typeof openDb>;
export function saleUnitPrice(product:any,quantity:number){
  let price=product.live_price;
  const tiers=JSON.parse(product.quantity_tiers_json||'[]');
  for(const tier of tiers) if(quantity>=tier.min_qty)price=tier.unit_price;
  return price;
}
export function registerLiveProductSales(app:Hono<{Variables:{user:User|null}}>,db:DB){
  db.exec(`CREATE TABLE IF NOT EXISTS live_product_photos(product_id INTEGER PRIMARY KEY REFERENCES live_products(id),mime_type TEXT NOT NULL,image_data BLOB NOT NULL,updated_at INTEGER NOT NULL)`);
  app.get('/api/live/product-image/:id',c=>{
    const row=db.prepare(`SELECT ph.* FROM live_product_photos ph JOIN live_products p ON p.id=ph.product_id WHERE ph.product_id=? AND p.status='available'`).get(Number(c.req.param('id'))) as any;
    if(!row)return c.notFound();
    c.header('Content-Type',row.mime_type);c.header('Cache-Control','public, max-age=300');return c.body(row.image_data);
  });
  app.patch('/api/work/admin/live/products/:id/sale-details',async c=>{
    if(c.get('user')?.role!=='admin')return c.json({error:'접근 권한이 없습니다.'},403);
    const id=Number(c.req.param('id')),b=await c.req.json().catch(()=>null);
    if(!b||!db.prepare('SELECT 1 FROM live_products WHERE id=?').get(id))return c.json({error:'제품을 확인해 주세요.'},400);
    const tiers=b.quantity_tiers||[];
    if(!Array.isArray(tiers)||tiers.length>20||tiers.some((x:any)=>!Number.isInteger(x.min_qty)||x.min_qty<1||x.min_qty>20||!Number.isSafeInteger(x.unit_price)||x.unit_price<1)||new Set(tiers.map((x:any)=>x.min_qty)).size!==tiers.length)return c.json({error:'수량별 단가를 확인해 주세요.'},400);
    const components=b.bundle_components||[];
    if(!Array.isArray(components)||components.length>10||components.some((x:any)=>!Number.isSafeInteger(x)||x<1||x===id)||new Set(components).size!==components.length||components.some((x:number)=>!db.prepare('SELECT 1 FROM live_products WHERE id=?').get(x)))return c.json({error:'세트 구성 제품을 확인해 주세요.'},400);
    const gallery=b.gallery_product_ids;
    if(gallery!==undefined&&(!Array.isArray(gallery)||gallery.length>6||gallery.some((x:any)=>!Number.isSafeInteger(x)||x<1||!db.prepare('SELECT 1 FROM live_products WHERE id=?').get(x))||new Set(gallery).size!==gallery.length))return c.json({error:'대표사진 구성 제품을 확인해 주세요.'},400);
    let photo:any=null;
    if(b.campaign_image_id){
      const row=db.prepare('SELECT data FROM campaign_images WHERE id=?').get(Number(b.campaign_image_id)) as any;
      if(!row)return c.json({error:'캠페인 이미지를 찾을 수 없습니다.'},400);
      photo={bytes:row.data,mime:'image/jpeg'};
    }
    if(b.image_data_url){
      const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(b.image_data_url));
      if(!match||match[2].length>2700000)return c.json({error:'2MB 이하 제품 사진을 등록해 주세요.'},400);
      const bytes=Buffer.from(match[2],'base64');
      if(bytes.length<32||!(bytes.subarray(0,3).equals(Buffer.from([255,216,255]))||bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',0,4)==='RIFF'))return c.json({error:'제품 사진 형식을 확인해 주세요.'},400);
      photo={bytes,mime:match[1]};
    }
    db.transaction(()=>{
      db.prepare('UPDATE live_products SET description_ko=?,quantity_tiers_json=?,bundle_components_json=?,brand_direct=?,updated_at=? WHERE id=?').run(String(b.description_ko||'').slice(0,6000),JSON.stringify(tiers.sort((a:any,b:any)=>a.min_qty-b.min_qty)),JSON.stringify(components),b.brand_direct===true?1:0,Date.now(),id);
      if(gallery!==undefined)db.prepare('UPDATE live_products SET gallery_product_ids_json=? WHERE id=?').run(JSON.stringify(gallery),id);
      if(photo)db.prepare('INSERT INTO live_product_photos(product_id,mime_type,image_data,updated_at) VALUES(?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET mime_type=excluded.mime_type,image_data=excluded.image_data,updated_at=excluded.updated_at').run(id,photo.mime,photo.bytes,Date.now());
    })();return c.json({success:true});
  });
}
