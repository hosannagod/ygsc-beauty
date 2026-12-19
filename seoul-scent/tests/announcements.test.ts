import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, hashPassword } from '../src/seoul/db.js';
import { createApp } from '../src/seoul/app.js';
test('announcements support Korean, English, admin posting and edits with role protection', async () => {
  const db=openDb(':memory:');const app=createApp(db);
  try{
    const cookies:Record<string,string>={};
    for(const role of ['admin','influencer']){
      db.prepare('INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)').run(role+'@test.com',role,role,hashPassword('Test-pass-123!'));
      const login=await app.request('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:role+'@test.com',password:'Test-pass-123!'})});
      cookies[role]=login.headers.get('set-cookie')!.split(';')[0];
    }
    const req=(role:string,path:string,method='GET',body?:any)=>app.request(path,{method,headers:{Cookie:cookies[role]||'','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    assert.equal((await req('', '/api/work/announcements')).status,401);
    const ko=await (await req('influencer','/api/work/announcements')).json() as any;
    assert.match(ko.announcements[0].title,/모집 안내/);
    const en=await (await req('influencer','/api/work/announcements?lang=en')).json() as any;
    assert.match(en.announcements[0].title,/New Collaborations/);
    const payload={title:'새 공지사항',body:'새로운 캠페인을 확인해 주세요.',title_en:'New announcement',body_en:'Please check the new campaigns.'};
    assert.equal((await req('influencer','/api/work/admin/announcements','POST',payload)).status,403);
    const posted=await req('admin','/api/work/admin/announcements','POST',payload);assert.equal(posted.status,201);
    const {id}=await posted.json() as any;
    assert.equal((await req('influencer',`/api/work/admin/announcements/${id}`,'PUT',payload)).status,403);
    assert.equal((await req('admin',`/api/work/admin/announcements/${id}`,'PUT',{...payload,title:'수정 공지사항'})).status,200);
    const list=await (await req('influencer','/api/work/announcements')).json() as any;
    assert.equal(list.announcements[0].title,'수정 공지사항');
    const page=await (await req('admin','/announcements')).text();assert.match(page,/공지사항/);assert.doesNotMatch(page,/Announcements \/ 공지사항/);
  }finally{db.close();}
});
