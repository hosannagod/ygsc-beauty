import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDb,hashPassword} from '../src/seoul/db.js';
import {createApp} from '../src/seoul/app.js';
import {defaultRejectionFeedback,promotionLink} from '../src/seoul/onboarding.js';

test('rejection supplies editable English resubmission instructions and includes the saved reason in the notification',async()=>{
 const db=openDb(':memory:');try{
  const pw='Test-password-123!',hash=hashPassword(pw);
  db.prepare("INSERT INTO users(id,email,name,role,password_hash) VALUES(1,'admin@example.com','Admin','admin',?),(2,'creator@example.com','Creator','influencer',?)").run(hash,hash);
  const app=createApp(db),cookie=(await app.request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.com',password:pw})})).headers.get('set-cookie')!.split(';')[0];
  const get=()=>app.request('/api/work/admin/onboarding',{headers:{Cookie:cookie}});
  assert.equal((await (await get()).json() as any).default_rejection_feedback,defaultRejectionFeedback);
  for(const [id,feedback] of [[1,undefined],[2,'Please include the promotional link in your story.']] as const){
   db.prepare("INSERT INTO onboarding_submissions(id,user_id,url,status,created_at) VALUES(?,2,'https://example.com/post','pending',?)").run(id,Date.now());
   const response=await app.request('/api/work/admin/onboarding/'+id+'/review',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({decision:'rejected',feedback})});assert.equal(response.status,200);
   const expected=feedback||defaultRejectionFeedback,row=db.prepare('SELECT status,feedback FROM onboarding_submissions WHERE id=?').get(id) as any;
   assert.equal(row.status,'rejected');assert.equal(row.feedback,expected);
   const notice=db.prepare('SELECT message,path FROM notifications WHERE user_id=2 ORDER BY id DESC LIMIT 1').get() as any;
   assert.ok(notice.message.includes(expected));assert.equal(notice.path,'/profile');
  }
  assert.ok(defaultRejectionFeedback.includes(promotionLink));
  assert.equal((db.prepare('SELECT onboarding_approved FROM influencer_profiles WHERE user_id=2').get() as any).onboarding_approved,0);
 }finally{db.close();}
});
