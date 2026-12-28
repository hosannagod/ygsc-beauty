import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDb,hashPassword} from '../src/seoul/db.js';
import {createApp} from '../src/seoul/app.js';

test('campaign exemption bypasses only quota and preserves consent, verification, dates and duplicate checks',async()=>{
 const db=openDb(':memory:');
 try{
  const password='Test-password-123!',pw=hashPassword(password),future=Date.now()+86400000;
  for(const [id,role]of [[1,'admin'],[2,'brand'],[3,'influencer'],[4,'influencer']] as const)
   db.prepare('INSERT INTO users(id,email,name,role,password_hash) VALUES(?,?,?,?,?)').run(id,role+id+'@example.com',role,role,pw);
  db.prepare("UPDATE influencer_profiles SET phone='01012345678',social_url='https://instagram.com/test',followers=1000 WHERE user_id IN (3,4)").run();
  db.prepare('UPDATE influencer_profiles SET onboarding_approved=1 WHERE user_id=3').run();
  for(let id=1;id<=7;id++)db.prepare(`INSERT INTO campaigns(id,brand_id,title,product,description,guidelines,capacity,pay_type,recruit_date,draft_date,final_date,recruit_due,draft_due,final_due,status) VALUES(?,2,'Test','Product','Description','Guide',10,'gifted','2099-01-01','2099-01-02','2099-01-03',?,?,?,'recruiting')`).run(id,future,future+86400000,future+172800000);
  for(let id=1;id<=5;id++)db.prepare("INSERT INTO applications(campaign_id,influencer_id,status,consent_at,phone,address) VALUES(?,3,'applied',1,'01012345678','')").run(id);
  const app=createApp(db),cookies:Record<number,string>={};
  for(const [id,role]of [[1,'admin'],[2,'brand'],[3,'influencer'],[4,'influencer']] as const){
   const r=await app.request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:role+id+'@example.com',password})});cookies[id]=r.headers.get('set-cookie')!.split(';')[0];
  }
  const req=(uid:number,path:string,method='GET',body?:any)=>app.request('/api/work'+path,{method,headers:{Cookie:cookies[uid],'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const consent={secondary_use_consent:true,original_delivery_consent:true},enable='/admin/campaigns/6/application-quota-exemption';
  assert.equal((await req(3,'/campaigns/6/apply','POST',consent)).status,409);
  assert.equal((await req(2,enable,'PUT',{enabled:true})).status,403);
  assert.equal((await req(1,enable,'PUT',{enabled:true})).status,200);
  assert.equal((await req(4,'/campaigns/6/apply','POST',consent)).status,409);
  assert.equal((await req(3,'/campaigns/6/apply','POST',{})).status,400);
  db.prepare('UPDATE campaigns SET recruit_start=? WHERE id=6').run(future);
  assert.equal((await req(3,'/campaigns/6/apply','POST',consent)).status,409);
  db.prepare('UPDATE campaigns SET recruit_start=0 WHERE id=6').run();
  assert.equal((await req(3,'/campaigns/6/apply','POST',consent)).status,201);
  assert.equal((await req(3,'/campaigns/6/apply','POST',consent)).status,409);
  const profile=await (await req(3,'/profile')).json() as any;
  assert.equal(profile.profile.application_quota.used,5);
  assert.equal((await req(3,'/campaigns/7/apply','POST',consent)).status,409);
  assert.equal((await req(1,enable,'PUT',{enabled:false})).status,200);
  assert.equal((await (await req(3,'/profile')).json() as any).profile.application_quota.used,6);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE action='campaign_quota_exemption'").get() as any).n,2);
 }finally{db.close();}
});
