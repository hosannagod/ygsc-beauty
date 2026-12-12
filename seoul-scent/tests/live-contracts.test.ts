import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";
import { contractDates } from "../src/seoul/live-contracts.js";

test("host contract starts on signature day and ends three calendar months later", () => {
  assert.deepEqual(contractDates(Date.parse("2026-12-14T00:30:00+09:00")), {startsOn:"2026-12-14",endsOn:"2027-03-13"});
  assert.deepEqual(contractDates(Date.parse("2027-01-31T22:00:00+09:00")), {startsOn:"2027-01-31",endsOn:"2027-04-29"});
  assert.deepEqual(contractDates(Date.parse("2026-12-13T23:30:00+09:00")), {startsOn:"2026-12-13",endsOn:"2027-03-12"});
});

test("admin schedules only completed host contracts and host signs own document", async () => {
  const previous = Object.fromEntries(["EMAIL_PROVIDER","EMAIL_FROM","APP_ORIGIN","BREVO_API_KEY","NODE_ENV"].map(k=>[k,process.env[k]]));
  Object.assign(process.env,{EMAIL_PROVIDER:"brevo",EMAIL_FROM:"contracts@example.com",APP_ORIGIN:"https://example.com",BREVO_API_KEY:"test"});
  const db=openDb(":memory:"), app=createApp(db), password="Test-password-123!";
  try {
    for(const [role,email] of [["admin","admin@example.com"],["influencer","host@example.com"],["brand","brand@example.com"]])
      db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)").run(email,role,role,hashPassword(password));
    const login=async(email:string)=>{const r=await app.request("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password})});assert.equal(r.status,200);return r.headers.get("set-cookie")!.split(";")[0]};
    const admin=await login("admin@example.com"), host=await login("host@example.com"), brand=await login("brand@example.com");
    const request=(path:string,method:string,cookie:string,data?:unknown)=>app.request(path,{method,headers:{Cookie:cookie,...(data?{"Content-Type":"application/json"}:{})},body:data?JSON.stringify(data):undefined});
    assert.equal((await request("/admin/live/contracts","GET",brand)).status,403);
    assert.equal((await request("/api/work/admin/live/contracts","GET",host)).status,403);
    const now=Date.now();
    db.prepare(`INSERT INTO live_host_applicants(email,name,phone,source,status,legal_name,shipping_phone,postal_code,shipping_address,address_detail,platform_account,fixed_schedule,created_at,updated_at)
      VALUES(?,?,?,'web','info_submitted',?,?,?,?,?,?,?,?,?)`).run("host@example.com","Host","01012345678","Host Legal","01012345678","12345","서울시 강남구 테스트로 1","101호","TikTok @host","월/수/금 20:00",now,now);
    const id=(db.prepare("SELECT id FROM live_host_applicants WHERE email='host@example.com'").get() as any).id;
    const when=Date.now()+3600_000;
    const preview=await request("/api/work/admin/live/contracts/schedule","POST",admin,{scheduled_at:when,payout_day:20});
    assert.equal(preview.status,200);
    const previewData=await preview.json() as any;
    assert.deepEqual(previewData.expected_ids,[id]);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM broadcast_email_outbox").get() as any).n,0);
    process.env.NODE_ENV="production";
    assert.equal((await request("/api/work/admin/live/contracts/schedule","POST",admin,{scheduled_at:when,payout_day:20,confirm:true,terms_approved:true,expected_ids:[id]})).status,409);
    process.env.NODE_ENV="test";
    const queued=await request("/api/work/admin/live/contracts/schedule","POST",admin,{scheduled_at:when,payout_day:20,confirm:true,terms_approved:true,expected_ids:[id]});
    assert.equal((await queued.json() as any).queued,1);
    assert.equal((await request("/api/work/admin/live/contracts/schedule","POST",admin,{scheduled_at:when,payout_day:20,confirm:true,terms_approved:true,expected_ids:[id]})).status,409);
    const hostPage=await request("/api/work/live/contract","GET",host);
    assert.equal(hostPage.status,200);
    const contract=(await hostPage.json() as any).contract;
    assert.match(contract.html,/Host Legal/);
    assert.match(contract.html,/12345/);
    const body={terms_accepted:true,address_confirmed:true,legal_name:"Host Legal",password};
    assert.equal((await request("/api/work/live/contract/sign","POST",host,body)).status,409);
    db.prepare("UPDATE broadcast_email_outbox SET status='sent',sent_at=?").run(Date.now());
    assert.equal((await request("/api/work/live/contract/sign","POST",host,{...body,password:"wrong"})).status,403);
    const signed=await request("/api/work/live/contract/sign","POST",host,body);
    assert.equal(signed.status,200);
    const dates=await signed.json() as any;
    assert.equal(dates.startsOn,new Date(Date.now()+9*3600_000).toISOString().slice(0,10));
    const signedView=await request("/api/work/live/contract","GET",host);
    const signedContract=(await signedView.json() as any).contract;
    assert.match(signedContract.html,/class="signature-name">Host Legal/);
    assert.match(signedContract.html,new RegExp(`${dates.startsOn} ~ ${dates.endsOn}`));
    assert.ok(signedContract.signed_hash);
    const hostDocument=await request("/live/contract/document","GET",host);
    assert.equal(hostDocument.status,200);
    assert.match(await hostDocument.text(),/계약 문서 SHA-256/);
    assert.equal((await request(`/admin/live/contracts/${id}/document`,"GET",brand)).status,403);
    assert.equal((await request(`/admin/live/contracts/${id}/document`,"GET",admin)).status,200);
    assert.equal((await request("/api/work/live/contract/sign","POST",host,body)).status,409);
    const adminList=await request("/api/work/admin/live/contracts","GET",admin);
    assert.equal((await adminList.json() as any).hosts[0].contract_status,"signed");
  } finally {db.close();for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
