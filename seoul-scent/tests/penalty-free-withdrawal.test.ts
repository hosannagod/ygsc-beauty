import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDb,hashPassword} from '../src/seoul/db.js';
import {createApp} from '../src/seoul/app.js';

test('admin cancellation records the operational reason without penalties and protects shipped or submitted work',async()=>{
 const db=openDb(':memory:');try{
  const password='Test-password-123!',pw=hashPassword(password);
  db.prepare("INSERT INTO users(id,email,name,role,password_hash) VALUES(1,'admin@example.com','Admin','admin',?),(2,'brand@example.com','Brand','brand',?),(3,'creator@example.com','Creator','influencer',?)").run(pw,pw,pw);
  db.prepare("UPDATE influencer_profiles SET no_show_count=1,blocked_until=123,blacklisted=0,tier=1 WHERE user_id=3").run();
  for(let id=1;id<=4;id++)db.prepare("INSERT INTO campaigns(id,brand_id,title,product,description,guidelines,capacity,pay_type,recruit_date,draft_date,final_date,recruit_due,draft_due,final_due,status) VALUES(?,2,'Expired','Product','Description','Guide',5,'gifted','','','',1,2,3,'closed')").run(id);
  for(let id=1;id<=4;id++)db.prepare("INSERT INTO applications(id,campaign_id,influencer_id,status,consent_at,phone,address) VALUES(?,?,3,'selected',1,'01012345678','Seoul')").run(id,id===1?1:id);
  db.prepare("UPDATE applications SET tracking_number='123456789',carrier='CJ' WHERE id=2").run();
  db.prepare("UPDATE applications SET draft_url='https://example.com/draft' WHERE id=3").run();
  db.prepare("UPDATE applications SET final_url='https://example.com/final' WHERE id=4").run();
  const app=createApp(db),cookies:Record<string,string>={};
  for(const role of ['admin','brand']){const r=await app.request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:role+'@example.com',password})});cookies[role]=r.headers.get('set-cookie')!.split(';')[0];}
  const req=(id:number,role='admin')=>app.request('/api/work/admin/applications/'+id+'/withdraw',{method:'POST',headers:{Cookie:cookies[role],'Content-Type':'application/json'},body:JSON.stringify({confirm_email:'creator@example.com',reason:'최종 기한 경과 · 배송 진행 기록 없음 · 페널티 없는 운영 취소'})});
  const snapshot=()=>db.prepare('SELECT no_show_count,blocked_until,blacklisted,tier,completed_count FROM influencer_profiles WHERE user_id=3').get();
  const before=snapshot();assert.equal((await req(1,'brand')).status,403);
  const cancelled=await req(1);assert.equal(cancelled.status,200);assert.equal((await cancelled.json() as any).penalty_applied,false);
  assert.deepEqual(snapshot(),before);
  const row=db.prepare('SELECT status,withdrawn_at FROM applications WHERE id=1').get() as any;assert.equal(row.status,'rejected');assert.ok(row.withdrawn_at>0);
  assert.match((db.prepare('SELECT note FROM application_events WHERE application_id=1').get() as any).note,/페널티 없는 운영 취소/);
  assert.equal((await req(1)).status,409);
  for(const id of [2,3,4])assert.equal((await req(id)).status,409);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE action='application_withdraw'").get() as any).n,1);
 }finally{db.close();}
});
