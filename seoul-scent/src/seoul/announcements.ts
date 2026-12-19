import type { Hono } from 'hono';
import type { User } from './db.js';
import { type DB, WorkflowError, text, integer } from './workflow.js';
import { contentTranslator } from './content-translation.js';
const initialTitle = '새 캠페인과 무료 샘플, 라이브커머스 호스트 모집 안내';
const initialBody = `안녕하세요, 서울센트 운영자 David Kim입니다.
서울센트 크리에이터 커뮤니티에 함께해 주셔서 감사합니다.

💬 카카오톡 크리에이터 오픈채팅방

캠페인 소식과 활동 공지를 확인하고 운영팀의 안내를 받아보세요.
https://open.kakao.com/o/gKM5lLKi
참여 코드: 1101
입장 시 프로필 이름은 서울센트에 가입한 이름으로 설정해 주세요.

✨ 캠페인 신청하기

내 채널에서 소개하고 싶은 제품을 찾아보세요. 캠페인별 지원 조건과 마감일을 확인한 뒤 계정으로 신청해 주세요.
https://seoul-scent.onrender.com/campaigns

🎥 라이브커머스 호스트 모집

브론즈 이상으로 인증된 크리에이터라면 지원할 수 있습니다.
이미 서울센트를 통해 수익을 발생시키는 크리에이터들이 있으며, 좋은 제품을 선보이는 브랜드들이 함께하고 있습니다.

선정된 호스트에게는 방송 준비를 위한 제품 샘플을 무료로 제공합니다. 호스트 계약과 방송 이행 조건이 적용됩니다.
판매 수익쉐어는 성과와 합의에 따라 15~30%이며, 고정급여는 없습니다.

호스트 지원하기
https://seoul-scent.onrender.com/live/apply
아직 브론즈가 아니라면 내 프로필에서 인증 절차를 완료한 뒤 지원해 주세요.
https://seoul-scent.onrender.com/profile

문의 안내

이메일: hosannagod@gmail.com
카카오톡 ID: Bangbae3dong
함께 좋은 성과를 만들어가길 기대합니다.
David Kim · Seoul Scent`;
const initialEnglish = `Hi creators,
This is David Kim from Seoul Scent. Thank you for being part of our global creator community!

💬 Join Our KakaoTalk Creator Group

Get campaign updates, activity announcements, and support from our team.
https://open.kakao.com/o/gKM5lLKi
Entry code: 1101
Please use the same name you registered with on Seoul Scent.

✨ Find Your Next Campaign

Discover products you’d love to share with your audience. Check each campaign’s requirements and deadline, then apply through your account.
https://seoul-scent.onrender.com/campaigns

🎥 Become a Live Commerce Host

Applications are open to verified Bronze-tier creators and above!
Creators are already generating revenue through Seoul Scent, and we’re working with brands offering great products for your audience.

Selected hosts receive free product samples to prepare for their broadcasts, subject to the host agreement and broadcasting requirements.
Earn a 15–30% sales revenue share, based on performance and agreement. This opportunity has no fixed salary.

Apply to become a host
https://seoul-scent.onrender.com/live/apply
Not Bronze yet? Complete the verification steps in your account before applying.
https://seoul-scent.onrender.com/profile

Contact us

Email: hosannagod@gmail.com
KakaoTalk ID: Bangbae3dong
We look forward to creating great results together!
David Kim · Seoul Scent`;
export function registerAnnouncements(app: Hono<{ Variables: { user: User | null } }>, db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS creator_announcements (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
    title_en TEXT NOT NULL DEFAULT '', body_en TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`);
  db.prepare(`INSERT OR IGNORE INTO creator_announcements(id,title,body,title_en,body_en,created_at,updated_at) VALUES(1,?,?,?,?,?,?)`)
    .run(initialTitle, initialBody, 'New Collaborations, Free Samples & Live Commerce Opportunities', initialEnglish, Date.now(), Date.now());
  const translate = contentTranslator(db);
  app.get('/api/work/announcements', async c => {
    const user=c.get('user');
    if (!user) return c.json({error:'로그인이 필요합니다.'},401);
    const rows=db.prepare('SELECT * FROM creator_announcements ORDER BY id DESC').all() as any[];
    if(c.req.query('lang')==='en') for(const row of rows){
      row.title_ko=row.title;row.body_ko=row.body;
      const result=await translate({title:row.title,title_en:row.title_en,product:'',description:row.body,description_en:row.body_en,guidelines:''});
      row.title=result.translated.title||row.title;
      row.body=result.translated.description||row.body;
      row.translation_unavailable=result.unavailable.length>0;
    }
    return c.json({announcements:rows});
  });
  for(const method of ['post','put'] as const) app[method](method==='post'?'/api/work/admin/announcements':'/api/work/admin/announcements/:id',async c=>{
    const user=c.get('user');
    if(!user)return c.json({error:'로그인이 필요합니다.'},401);
    if(user.role!=='admin')return c.json({error:'접근 권한이 없습니다.'},403);
    try{
      const data=await c.req.json().catch(()=>null);
      if(!data||typeof data!=='object'||Array.isArray(data))return c.json({error:'입력 내용을 확인해 주세요.'},400);
      const title=text(data.title,'제목',2,180),body=text(data.body,'내용',10,12000);
      const titleEn=text(data.title_en??'','영어 제목',0,400),bodyEn=text(data.body_en??'','영어 내용',0,20000);
      const now=Date.now();
      let id:number;
      if(method==='post')id=Number(db.prepare('INSERT INTO creator_announcements(title,body,title_en,body_en,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(title,body,titleEn,bodyEn,now,now).lastInsertRowid);
      else{
        id=integer(Number(c.req.param('id')),'공지 ID',1);
        if(!db.prepare('UPDATE creator_announcements SET title=?,body=?,title_en=?,body_en=?,updated_at=? WHERE id=?').run(title,body,titleEn,bodyEn,now,id).changes)return c.json({error:'공지를 찾을 수 없습니다.'},404);
      }
      return c.json({id},method==='post'?201:200);
    }catch(error){if(error instanceof WorkflowError)return c.json({error:error.message},error.status as any);throw error;}
  });
}
