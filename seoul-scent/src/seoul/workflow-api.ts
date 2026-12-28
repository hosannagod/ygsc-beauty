import { applicationQuota } from "./application-quota.js";
import { importSecondProject } from "./project-import.js";
import { finalizeSelection } from "./selection.js";
import { registerOnboarding, campaignEligible } from "./onboarding.js";
import { tierLabel } from "./tier.js";
import { importActivities, historicalActivities } from "./activity-import.js";
import { importInfluencers } from "./influencer-import.js";
import { mergeInfluencers } from "./influencer-merge.js";
import { queueSelectionEmail, queueBrandCampaignClosedEmail, queueBrandSelectionReminderEmail, emailStatus, emailConfig } from "./email.js";
import {
  profileComplete,
  socialProfileUrl,
  nationalityValue,
} from "./profile.js";
import {
  certificatePage,
  issueCertificate,
  certificateSummary,
} from "./certificate.js";
import {
  parseCampaignImages,
  saveCampaignImages,
  campaignImages,
} from "./campaign-images.js";
import { shippingTrackingUrl } from "./shipping-tracking.js";
import { overdueFinalAt, overdueFinalPrefix, overdueFinalSubject, overdueFinalRows, overdueFinalBody } from "./overdue-final-email.js";
import { contentTranslator, englishFields } from "./content-translation.js";
import { validateWorkbookArchive } from "./xlsx-safety.js";
import type { Hono, Context } from "hono";
import { hashPassword, verifyPassword, type User } from "./db.js";
import ExcelJS from "exceljs";
import { readFile, mkdir, writeFile, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import {
  type DB,
  WorkflowError,
  fail,
  text,
  integer,
  deadline,
  productLink,
  recruitmentDates,
  seoulToday,
  externalLink,
  campaignFor,
  applicationFor,
  event,
  notify,
  recalculateTier,
  sweepDeadlines,
} from "./workflow.js";
export function registerWorkflow(
  app: Hono<{ Variables: { user: User | null } }>,
  db: DB,
) {
  registerOnboarding(app, db);
  const translateContent = contentTranslator(db);
  app.post("/api/work/admin/influencers/import", async (c) => {
    const u = c.get("user");
    if (!u) return c.json({ error: "로그인이 필요합니다." }, 401);
    if (u.role !== "admin")
      return c.json({ error: "접근 권한이 없습니다." }, 403);
    try {
      const b = await c.req.json().catch(() => null);
      if (!b || typeof b !== "object" || Array.isArray(b))
        fail("입력 내용을 확인해 주세요.");
      if (
        typeof b.file !== "string" ||
        b.file.length > 2_800_000 ||
        !/^[A-Za-z0-9+/]+=*$/.test(b.file)
      )
        fail("2MB 이하 XLSX 파일을 선택해 주세요.");
      return c.json(
        await importInfluencers(
          db,
          Buffer.from(b.file, "base64"),
          b.initial_password,
          b.dry_run !== false,
          u.id,
        ),
      );
    } catch (e) {
      if (e instanceof WorkflowError)
        return c.json({ error: e.message }, e.status as any);
      throw e;
    }
  });
  app.get("/api/work/campaigns/:id/english", async (c) => {
    try {
      const u = c.get("user");
      if (!u) return c.json({ error: "Please sign in." }, 401);
      const campaign = campaignFor(db, Number(c.req.param("id")), u);
      return c.json(
        await translateContent(campaign, c.req.query("scope") === "summary"),
      );
    } catch (e) {
      if (e instanceof WorkflowError)
        return c.json({ error: e.message }, e.status as any);
      throw e;
    }
  });
  const current = (c: any): User => {
    const u = c.get("user");
    if (!u) fail("로그인이 필요합니다.", 401);
    return u;
  };
  const role = (c: any, wanted: string): User => {
    const u = current(c);
    if (u.role !== wanted) fail("접근 권한이 없습니다.", 403);
    return u;
  };
  const id = (c: any) => integer(Number(c.req.param("id")), "ID", 1);
  const body = async (c: any) => {
    const data = await c.req.json().catch(() => null);
    if (!data || typeof data !== "object" || Array.isArray(data))
      fail("입력 내용을 확인해 주세요.");
    return data;
  };
  const wrap =
    (
      fn: (
        c: Context<{ Variables: { user: User | null } }>,
      ) => Response | Promise<Response>,
    ) =>
    async (c: Context<{ Variables: { user: User | null } }>) => {
      try {
        return await fn(c);
      } catch (e) {
        if (e instanceof WorkflowError)
          return c.json({ error: e.message }, e.status as any);
        throw e;
      }
    };
  const restoreNoShow = (application: any, admin: User, reason: string) => {
    const previous = db.prepare(
      `SELECT status FROM application_events WHERE application_id=?
       AND status IN ('selected','shipping','revision_requested','draft_approved')
       ORDER BY id DESC LIMIT 1`,
    ).get(application.id) as { status: string } | undefined;
    if (!previous) throw new WorkflowError("복구할 이전 참여 단계를 찾을 수 없습니다.", 409);
    const profile = db.prepare("SELECT no_show_count FROM influencer_profiles WHERE user_id=?")
      .get(application.influencer_id) as { no_show_count: number } | undefined;
    if (!profile?.no_show_count) fail("노쇼 제재 이력을 확인해 주세요.", 409);
    const rules = db.prepare("SELECT blacklist_after FROM workflow_settings WHERE id=1").get() as { blacklist_after: number };
    const now = Date.now();
    const restored = db.prepare("UPDATE applications SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='no_show'")
      .run(previous.status, application.id);
    if (!restored.changes) fail("이미 노쇼 상태가 해제됐습니다.", 409);
    db.prepare(`UPDATE influencer_profiles SET no_show_count=no_show_count-1,
      blocked_until=CASE WHEN no_show_count<=1 THEN 0 ELSE blocked_until END,
      blacklisted=CASE WHEN no_show_count-1<? THEN 0 ELSE blacklisted END WHERE user_id=?`)
      .run(rules.blacklist_after, application.influencer_id);
    recalculateTier(db, application.influencer_id);
    event(db, application, admin.id, previous.status, `노쇼 처리 취소: ${reason}`, "", now);
    notify(db, application.influencer_id,
      `${application.title}: 노쇼 처리가 취소됐습니다. 최종 업로드 마감일 ${application.final_date}까지 참여 내역을 확인해 주세요.`,
      `/applications/${application.id}`);
    db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
      .run(admin.id, application.influencer_id, "application_no_show_restore", `application:${application.id};reason:${reason}`, now);
    return previous.status;
  };
  app.post(
    "/api/work/admin/projects/second/import",
    wrap(async (c) => {
      const u = role(c, "admin"),
        b = await body(c);
      if (
        typeof b.file !== "string" ||
        b.file.length > 2_800_000 ||
        !/^[A-Za-z0-9+/]+=*$/.test(b.file)
      )
        fail("2MB 이하 XLSX 파일을 선택해 주세요.");
      return c.json(
        await importSecondProject(
          db,
          Buffer.from(b.file, "base64"),
          u.id,
          b.dry_run !== false,
          b.skip_invalid === true,
        ),
      );
    }),
  );
  app.post(
    "/api/work/applications/:id/consent",
    wrap(async (c) => {
      const u = current(c),
        a = applicationFor(db, id(c), u),
        b = await body(c);
      if (!["influencer", "admin"].includes(u.role))
        fail("접근 권한이 없습니다.", 403);
      const admin = u.role === "admin";
      if (admin && b.confirm_email !== a.influencer_email)
        fail("동의를 처리할 계정의 이메일을 확인해 주세요.", 409);
      if (!admin && a.status === "selected" && a.participation_due > 0 && Date.now() >= a.participation_due)
        fail("참여 확인 기한이 지나 추가 동의를 저장할 수 없습니다.", 409);
      if (
        a.campaign_deleted_at ||
        !["applied", "selected"].includes(a.status) ||
        !a.consent_version.startsWith("external-form-v2")
      )
        fail("추가 동의 대상이 아닙니다.", 409);
      if (
        b.secondary_use_consent !== true ||
        b.original_delivery_consent !== true
      )
        fail("필수 동의 항목을 모두 확인해 주세요.");
      db.transaction(() => {
        db.prepare(
          "UPDATE applications SET secondary_use_consent=1,original_delivery_consent=1,consent_at=?,consent_version=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        ).run(
          Date.now(),
          admin ? "secondary-use-v2-admin-recorded" : "secondary-use-v2",
          a.id,
        );
        if (admin)
          db.prepare(
            "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
          ).run(
            u.id,
            a.influencer_id,
            "application_consent_recorded",
            `application:${a.id}; administrator request`,
            Date.now(),
          );
        event(
          db,
          a,
          u.id,
          a.status,
          admin
            ? "운영사 요청으로 2차 활용 및 고화질 원본 제공 동의 완료 처리"
            : "2차 활용 및 고화질 원본 제공 추가 동의 완료",
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/certificate",
    wrap((c) => {
      const u = role(c, "influencer");
      return c.json(certificateSummary(db, u.id));
    }),
  );
  app.post(
    "/api/work/certificate",
    wrap((c) => {
      const certificate = issueCertificate(db, role(c, "influencer"));
      return c.json({ url: `/certificates/${certificate.id}` });
    }),
  );
  app.post(
    "/api/work/admin/users/:id/certificate",
    wrap((c) => {
      const actor = role(c, "admin");
      const person = db
        .prepare("SELECT id,name,email,role FROM users WHERE id=?")
        .get(id(c)) as User | undefined;
      if (!person) return fail("계정을 찾을 수 없습니다.", 404);
      if (person.role !== "influencer")
        fail("인플루언서 계정만 발급할 수 있습니다.", 409);
      const certificate = issueCertificate(db, person);
      db.prepare(
        "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
      ).run(
        actor.id,
        person.id,
        "certificate_issue",
        certificate.id,
        Date.now(),
      );
      return c.json({ url: `/certificates/${certificate.id}` });
    }),
  );
  app.get(
    "/certificates/:id",
    wrap((c) => {
      const u = current(c);
      const certificate = db
        .prepare("SELECT * FROM activity_certificates WHERE id=?")
        .get(c.req.param("id")) as any;
      if (!certificate) fail("수료증을 찾을 수 없습니다.", 404);
      if (u.role !== "admin" && certificate.user_id !== u.id)
        fail("접근 권한이 없습니다.", 403);
      return c.html(certificatePage(certificate));
    }),
  );
  app.post(
    "/api/work/admin/activities/import",
    wrap(async (c) => {
      const u = role(c, "admin"),
        b = await body(c);
      if (
        typeof b.file !== "string" ||
        b.file.length > 2_800_000 ||
        !/^[A-Za-z0-9+/]+=*$/.test(b.file)
      )
        fail("2MB 이하 XLSX 파일을 선택해 주세요.");
      return c.json(
        await importActivities(
          db,
          Buffer.from(b.file, "base64"),
          b.dry_run !== false,
          u.id,
          {
            createMissing: b.create_missing_accounts === true,
            password: b.initial_password ?? "0000",
          },
        ),
      );
    }),
  );
  // Sweep before each authenticated workflow request as well as the background timer.
  app.use("/api/work/*", async (c, next) => {
    if (c.get("user")) sweepDeadlines(db);
    await next();
  });
  app.get(
    "/api/work/grade-guide",
    wrap((c) => {
      current(c);
      return c.json(
        db
          .prepare(
            "SELECT tier2_count AS silver,tier3_count AS gold,tier4_count AS platinum FROM workflow_settings WHERE id=1",
          )
          .get(),
      );
    }),
  );
  app.get(
    "/api/work/profile",
    wrap((c) => {
      const u = role(c, "influencer");
      const profile = db
        .prepare("SELECT * FROM influencer_profiles WHERE user_id=?")
        .get(u.id);
      return c.json({
        user_name: u.name,
        profile: {
          ...(profile as any),
          complete: profileComplete(profile),
          campaign_eligible: campaignEligible(profile),
          application_quota: applicationQuota(db, u.id, (profile as any).tier),
        },
        history: historicalActivities(db, u.id),
      });
    }),
  );
  app.put(
    "/api/work/profile",
    wrap(async (c) => {
      const u = role(c, "influencer"),
        b = await body(c);
      const phone = text(b.phone, "연락처", 8, 30),
        address =
          b.address === undefined
            ? undefined
            : text(b.address, "배송지", 0, 300),
        social = text(b.social_url, "SNS 프로필 URL", 1, 500);
      if (!/^[+0-9 ()-]{8,30}$/.test(phone))
        fail("연락처 형식을 확인해 주세요.");
      if (!socialProfileUrl(social))
        fail("올바른 HTTP/HTTPS SNS 프로필 링크를 입력해 주세요.");
      const followers = integer(b.followers, "팔로워 수", 0, 100_000_000);
      const nationality =
        b.nationality === undefined ? null : nationalityValue(b.nationality);
      db.transaction(() => {
        db.prepare(
          "UPDATE influencer_profiles SET phone=?,address=COALESCE(?,address),social_url=?,followers=?,nationality=COALESCE(?,nationality),import_review_required=0 WHERE user_id=?",
        ).run(phone, address ?? null, social, followers, nationality, u.id);
        db.prepare("UPDATE users SET phone=? WHERE id=?").run(phone, u.id);
      })();
      return c.json({ success: true });
    }),
  );
  app.put(
    "/api/work/profile/shipping",
    wrap(async (c) => {
      const u = role(c, "influencer"),
        b = await body(c);
      const recipient = text(b.recipient_name, "수령인", 2, 60),
        phone = text(b.shipping_phone, "배송 연락처", 8, 30),
        postal = text(b.postal_code, "우편번호", 3, 12),
        address = text(b.address, "주소", 5, 200),
        detail = text(b.address_detail ?? "", "상세주소", 0, 150);
      if (
        !/^[+0-9 ()-]{8,30}$/.test(phone) ||
        !/^[A-Za-z0-9 -]{3,12}$/.test(postal)
      )
        fail("연락처·우편번호 형식을 확인해 주세요.");
      db.prepare(
        "UPDATE influencer_profiles SET recipient_name=?,shipping_phone=?,postal_code=?,address=?,address_detail=? WHERE user_id=?",
      ).run(recipient, phone, postal, address, detail, u.id);
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/campaigns",
    wrap((c) => {
      const u = current(c);
      const where =
        u.role === "brand"
          ? "WHERE c.deleted_at=0 AND c.brand_id=?"
          : u.role === "influencer"
            ? "WHERE c.deleted_at=0 AND c.is_draft=0 AND c.status='recruiting' AND c.recruit_due>?"
            : "WHERE c.deleted_at=0";
      const query = db.prepare(`SELECT c.*,u.name AS brand_name,
      (SELECT ci.id FROM campaign_images ci WHERE ci.campaign_id=c.id ORDER BY ci.position,ci.id LIMIT 1) AS thumbnail_id,
      (SELECT COUNT(*) FROM applications a WHERE a.campaign_id=c.id) AS applicant_count,
      (SELECT COUNT(*) FROM applications a WHERE a.campaign_id=c.id AND a.status NOT IN ('applied','rejected')) AS selected_count,
      (SELECT COUNT(*) FROM applications a WHERE a.campaign_id=c.id AND a.status='completed') AS completed_count
      FROM campaigns c JOIN users u ON u.id=c.brand_id ${where} ORDER BY c.id DESC`);
      return c.json({
        campaigns: u.role === "brand" ? query.all(u.id) : u.role === "influencer" ? query.all(Date.now()) : query.all(),
      });
    }),
  );
  app.get(
    "/api/work/brand/campaigns-overview",
    wrap((c) => {
      const brand = role(c, "brand");
      const now = Date.now();
      return c.json({
        campaigns: db.prepare(`SELECT c.id,c.title,c.title_en,u.name AS brand_name,
          c.capacity,c.recruit_start,c.recruit_due,c.published_at,
          (SELECT ci.id FROM campaign_images ci WHERE ci.campaign_id=c.id ORDER BY ci.position,ci.id LIMIT 1) AS thumbnail_id,
          (SELECT COUNT(*) FROM applications a
           WHERE a.campaign_id=c.id AND a.withdrawn_at=0) AS applicant_count
          FROM campaigns c JOIN users u ON u.id=c.brand_id
          WHERE c.brand_id!=? AND c.deleted_at=0 AND c.is_draft=0
            AND c.status='recruiting' AND c.recruit_due>?
          ORDER BY c.published_at DESC,c.id DESC`).all(brand.id, now),
      });
    }),
  );
  app.get(
    "/api/work/brand/campaigns-overview/:id/thumbnail",
    wrap((c) => {
      const brand = role(c, "brand");
      const campaignId = id(c);
      const row = db.prepare(`SELECT ci.data FROM campaigns campaign
        JOIN campaign_images ci ON ci.id=(
          SELECT id FROM campaign_images WHERE campaign_id=campaign.id ORDER BY position,id LIMIT 1)
        WHERE campaign.id=? AND campaign.brand_id!=? AND campaign.deleted_at=0
          AND campaign.is_draft=0 AND campaign.status='recruiting' AND campaign.recruit_due>?`
      ).get(campaignId, brand.id, Date.now()) as { data: Buffer } | undefined;
      if (!row) fail("사진을 찾을 수 없습니다.", 404);
      return new Response(new Uint8Array(row!.data), {
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Disposition": "inline",
          "Cache-Control": "private, max-age=60",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }),
  );
  app.put(
    "/api/work/campaigns/:id/capacity",
    wrap(async (c) => {
      const u = role(c, "admin"),
        b = await body(c);
      db.transaction(() => {
        const campaign = campaignFor(db, id(c), u, true);
        const capacity = integer(b.capacity, "선정 정원", 1, 500);
        const selected = (
          db
            .prepare(
              "SELECT count(*) n FROM applications WHERE campaign_id=? AND status NOT IN ('applied','rejected')",
            )
            .get(campaign.id) as any
        ).n;
        if (capacity < selected)
          fail(
            "선정 정원은 이미 선정된 인원보다 작게 설정할 수 없습니다.",
            409,
          );
        db.prepare("UPDATE campaigns SET capacity=? WHERE id=?").run(
          capacity,
          campaign.id,
        );
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_capacity',?,?)",
        ).run(
          u.id,
          JSON.stringify({
            campaign_id: campaign.id,
            previous: campaign.capacity,
            capacity,
          }),
          Date.now(),
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.put("/api/work/admin/campaigns/:id/application-quota-exemption",wrap(async c=>{
    const admin=role(c,"admin"),b=await body(c),campaign=campaignFor(db,id(c),admin,true);
    if(typeof b.enabled!=="boolean")fail("신청 한도 예외 여부를 확인해 주세요.");
    if(b.enabled&&(campaign.is_draft||campaign.status!=="recruiting"||campaign.recruit_due<=Date.now()))
      fail("모집 기간이 남은 공개 캠페인만 예외를 적용할 수 있습니다.",409);
    db.transaction(()=>{
      db.prepare("UPDATE campaigns SET application_quota_exempt=? WHERE id=?").run(b.enabled?1:0,campaign.id);
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_quota_exemption',?,?)")
        .run(admin.id,JSON.stringify({campaign_id:campaign.id,previous:campaign.application_quota_exempt,enabled:b.enabled,recruit_due:campaign.recruit_due}),Date.now());
    })();return c.json({campaign_id:campaign.id,application_quota_exempt:b.enabled,recruit_due:campaign.recruit_due});
  }));
  app.put(
    "/api/work/campaigns/:id/final-deadline",
    wrap(async (c) => {
      const u = current(c),
        b = await body(c);
      const campaign = campaignFor(db, id(c), u, true);
      if (campaign.is_draft || campaign.status !== "closed")
        fail("모집이 마감된 캠페인의 최종 업로드 기한만 연장할 수 있습니다.", 409);
      const finalDate = text(b.final_date, "최종 업로드 마감일", 10, 10);
      const finalDue = deadline(finalDate);
      if (finalDue <= campaign.final_due || finalDue <= Date.now())
        fail("현재 마감일보다 늦은 미래 날짜를 입력해 주세요.", 409);
      db.transaction(() => {
        if (campaign.review_required)
          db.prepare("UPDATE campaigns SET final_date=?,final_due=? WHERE id=?")
            .run(finalDate, finalDue, campaign.id);
        else
          db.prepare("UPDATE campaigns SET draft_date=?,draft_due=?,final_date=?,final_due=? WHERE id=?")
            .run(finalDate, finalDue, finalDate, finalDue, campaign.id);
        const participants = db.prepare(
          "SELECT id,influencer_id FROM applications WHERE campaign_id=? AND status NOT IN ('applied','rejected','completed','no_show')",
        ).all(campaign.id) as { id: number; influencer_id: number }[];
        for (const participant of participants)
          notify(db, participant.influencer_id,
            `${campaign.title}: 최종 업로드 마감일이 ${finalDate}로 연장되었습니다.`,
            `/applications/${participant.id}`);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_final_deadline_extend',?,?)",
        ).run(u.id, JSON.stringify({ campaign_id: campaign.id, previous: campaign.final_date, final_date: finalDate, notified: participants.length }), Date.now());
      })();
      return c.json({ success: true, final_date: finalDate });
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/disable-draft-review",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      const campaign = campaignFor(db, id(c), admin, true);
      if (b.confirm_title !== campaign.title)
        fail("캠페인명을 확인해 주세요.", 409);
      if (campaign.is_draft || campaign.status !== "closed" || !campaign.review_required)
        fail("초안 검수가 필요한 모집 마감 캠페인만 변경할 수 있습니다.", 409);
      if (campaign.final_due <= Date.now())
        fail("최종 제출 기한을 먼저 연장해 주세요.", 409);
      const result = db.transaction(() => {
        const changed = db.prepare(
          "UPDATE campaigns SET review_required=0,draft_date=final_date,draft_due=final_due WHERE id=? AND review_required=1"
        ).run(campaign.id);
        if (!changed.changes) fail("초안 검수 설정이 이미 변경되었습니다.", 409);
        const reset = db.prepare(
          "UPDATE applications SET status='shipping',updated_at=CURRENT_TIMESTAMP WHERE campaign_id=? AND status IN ('draft_submitted','revision_requested','draft_approved')"
        ).run(campaign.id);
        const participants = db.prepare(
          "SELECT id,influencer_id FROM applications WHERE campaign_id=? AND status NOT IN ('applied','rejected','completed','no_show')"
        ).all(campaign.id) as { id: number; influencer_id: number }[];
        for (const participant of participants)
          notify(db, participant.influencer_id,
            `${campaign.title}: 초안 검수가 해제되었습니다. 게시물을 공개한 뒤 최종 SNS 링크를 제출해 주세요.`,
            `/applications/${participant.id}`);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_draft_review_disabled',?,?)"
        ).run(admin.id, JSON.stringify({ campaign_id: campaign.id, previous_review_required: 1, reset_applications: reset.changes, notified: participants.length }), Date.now());
        return { success: true, review_required: false, reset_applications: reset.changes, notified: participants.length };
      })();
      return c.json(result);
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/restore-auto-no-shows",
    wrap(async (c) => {
      const admin = role(c, "admin"),
        campaign = campaignFor(db, id(c), admin, true),
        b = await body(c),
        expected = integer(b.expected_count, "복구 대상 인원", 0, 500);
      if (campaign.final_due <= Date.now() || campaign.status === "completed")
        fail("먼저 캠페인의 최종 업로드 마감일을 연장해 주세요.", 409);
      return c.json(db.transaction(() => {
        const rows = db.prepare(
          `SELECT a.*,c.title,c.final_date FROM applications a JOIN campaigns c ON c.id=a.campaign_id
           WHERE a.campaign_id=? AND a.status='no_show'
             AND EXISTS (SELECT 1 FROM application_events e WHERE e.id=(
               SELECT MAX(last.id) FROM application_events last WHERE last.application_id=a.id
             ) AND e.status='no_show' AND e.actor_id IS NULL
               AND e.note='제출 마감일 경과로 자동 노쇼 처리')
           ORDER BY a.id`,
        ).all(campaign.id) as any[];
        if (rows.length !== expected)
          fail(`복구 대상이 변경됐습니다. 현재 ${rows.length}명입니다.`, 409);
        if (b.dry_run !== false)
          return { eligible: rows.length, restored: 0, applied: false };
        for (const application of rows)
          restoreNoShow(application, admin, "최종 업로드 마감일 연장에 따른 자동 노쇼 복구");
        return { eligible: rows.length, restored: rows.length, applied: true };
      })());
    }),
  );
  app.post(
    "/api/work/admin/campaigns/drafts/bulk-delete",
    wrap(async (c) => {
      const u = role(c, "admin");
      const b = await body(c);
      if (!Array.isArray(b.ids) || b.ids.length < 1 || b.ids.length > 100 ||
          b.ids.some((value: unknown) => !Number.isSafeInteger(value) || Number(value) < 1) ||
          new Set(b.ids).size !== b.ids.length)
        fail("삭제할 비공개 초안을 1~100개 선택해 주세요.");
      const ids = b.ids as number[];
      const result = db.transaction(() => {
        const placeholders = ids.map(() => "?").join(",");
        const rows = db.prepare(`SELECT id,is_draft,deleted_at FROM campaigns WHERE id IN (${placeholders})`).all(...ids) as
          { id: number; is_draft: number; deleted_at: number }[];
        if (rows.length !== ids.length || rows.some((row) => !row.is_draft || row.deleted_at))
          fail("비공개 초안만 일괄 삭제할 수 있습니다. 목록을 새로고침해 주세요.", 409);
        const now = Date.now();
        db.prepare(`UPDATE campaigns SET deleted_at=? WHERE id IN (${placeholders})`).run(now, ...ids);
        db.prepare(`UPDATE email_outbox SET status='failed',last_error='campaign_deleted' WHERE application_id IN (SELECT id FROM applications WHERE campaign_id IN (${placeholders})) AND status='pending'`).run(...ids);
        const audit = db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_delete',?,?)");
        for (const campaignId of ids)
          audit.run(u.id, JSON.stringify({ campaign_id: campaignId, bulk: true }), now);
        return ids.length;
      })();
      return c.json({ success: true, deleted: result });
    }),
  );
  app.delete(
    "/api/work/campaigns/:id",
    wrap((c) => {
      const u = role(c, "admin");
      db.transaction(() => {
        const campaign = campaignFor(db, id(c), u, true);
        db.prepare("UPDATE campaigns SET deleted_at=? WHERE id=?").run(
          Date.now(),
          campaign.id,
        );
        db.prepare(
          "UPDATE email_outbox SET status='failed',last_error='campaign_deleted' WHERE application_id IN (SELECT id FROM applications WHERE campaign_id=?) AND status='pending'",
        ).run(campaign.id);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_delete',?,?)",
        ).run(u.id, JSON.stringify({ campaign_id: campaign.id }), Date.now());
      })();
      return c.json({ success: true });
    }),
  );
  app.post(
    "/api/work/campaigns",
    wrap(async (c) => {
      const u = current(c),
        b = await body(c);
      if (!["brand", "admin"].includes(u.role)) fail("접근 권한이 없습니다.", 403);
      const brandId = u.role === "admin" ? integer(Number(b.brand_id), "브랜드", 1) : u.id;
      if (u.role === "admin" && !db.prepare("SELECT 1 FROM users WHERE id=? AND role='brand' AND suspended_at=0").get(brandId))
        fail("활성 브랜드 계정을 선택해 주세요.");
      const title = text(b.title, "캠페인명", 2, 100),
        product = text(b.product, "제품", 2, 200),
        description = text(b.description, "제품 소개", 10, 4000),
        guidelines = text(b.guidelines ?? "", "가이드라인", 0, 6000);
      const guidelinesUrl = productLink(b.guidelines_url, "콘텐츠 가이드 링크");
      if (!guidelinesUrl) text(guidelines, "가이드라인", 10, 6000);
      const capacity = integer(b.capacity, "모집 인원", 1, 500),
        compensation = integer(b.compensation, "보상 금액", 0, 100_000_000);
      if (!["paid", "gifted"].includes(b.pay_type))
        fail("유가/무가 유형을 확인해 주세요.");
      if (b.pay_type === "paid" && compensation === 0)
        fail("유가 캠페인의 보상 금액을 입력해 주세요.");
      if (
        b.review_required !== undefined &&
        typeof b.review_required !== "boolean"
      )
        fail("초안 검수 설정을 확인해 주세요.");
      const review = b.review_required !== false;
      const productUrl = productLink(b.product_url);
      const startDate = b.recruit_start_date ?? seoulToday();
      const recruit = deadline(b.recruit_date),
        draft = review ? deadline(b.draft_date) : deadline(b.final_date),
        final = deadline(b.final_date);
      if (
        recruit <= Date.now() ||
        draft <= recruit ||
        (review && final <= draft)
      )
        fail(
          "모집 마감 < 초안 마감 < 최종 마감 순서로 미래 날짜를 설정해 주세요.",
        );
      const { start } = recruitmentDates(startDate, b.recruit_date, draft);
      const english = Object.fromEntries(
        englishFields.map((field) => [
          field,
          text(
            b[field + "_en"] ?? "",
            "영어 " + field,
            0,
            field === "guidelines"
              ? 12000
              : field === "description"
                ? 8000
                : 400,
          ),
        ]),
      );
      const images = parseCampaignImages(db, b.images);
      const campaignId = db.transaction(() => {
        const result = db
          .prepare(
            `INSERT INTO campaigns(brand_id,title,product,description,guidelines,capacity,pay_type,compensation,recruit_date,draft_date,final_date,recruit_due,draft_due,final_due,product_url,recruit_start_date,recruit_start,review_required,guidelines_url,is_draft,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            brandId,
            title,
            product,
            description,
            guidelines,
            capacity,
            b.pay_type,
            b.pay_type === "gifted" ? 0 : compensation,
            b.recruit_date,
            review ? b.draft_date : b.final_date,
            b.final_date,
            recruit,
            draft,
            final,
            productUrl,
            startDate,
            start,
            review ? 1 : 0,
            guidelinesUrl,
            1,
            "closed",
          );
        for (const field of englishFields)
          db.prepare(`UPDATE campaigns SET ${field}_en=? WHERE id=?`).run(
            english[field],
            result.lastInsertRowid,
          );
        const newId = Number(result.lastInsertRowid);
        saveCampaignImages(db, newId, images);
        return newId;
      })();
      return c.json({ id: campaignId }, 201);
    }),
  );
  app.post(
    "/api/work/campaigns/:id/duplicate",
    wrap((c) => {
      const u = current(c);
      if (!["admin", "brand"].includes(u.role)) fail("접근 권한이 없습니다.", 403);
      const source = campaignFor(db, id(c), u, true);
      const newId = db.transaction(() => {
        const fields = ["brand_id", "title", "product", "description", "guidelines", "capacity", "pay_type", "compensation", "product_url", "guidelines_url", "review_required", "recruit_start_date", "recruit_start", "recruit_date", "recruit_due", "draft_date", "draft_due", "final_date", "final_due", ...englishFields.map(field => field + "_en")];
        const result = db.prepare(`INSERT INTO campaigns(${fields.join(",")},is_draft,status) VALUES(${fields.map(() => "?").join(",")},1,'closed')`)
          .run(...fields.map(field => source[field]));
        const copiedId = Number(result.lastInsertRowid);
        db.prepare("INSERT INTO campaign_images(campaign_id,position,data) SELECT ?,position,data FROM campaign_images WHERE campaign_id=?")
          .run(copiedId, source.id);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_duplicate',?,?)")
          .run(u.id, `source:${source.id};copy:${copiedId}`, Date.now());
        return copiedId;
      })();
      return c.json({ id: newId }, 201);
    }),
  );
  app.get(
    "/api/work/admin/brands",
    wrap((c) => {
      role(c, "admin");
      return c.json({ brands: db.prepare("SELECT id,name,email,username FROM users WHERE role='brand' AND suspended_at=0 ORDER BY name,id").all() });
    }),
  );
  app.post(
    "/api/work/admin/brands/managed",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      const name = text(b.name, "브랜드명", 2, 60);
      const username = text(b.username, "관리용 아이디", 3, 40).toLowerCase();
      if (!/^[a-z0-9_-]+$/.test(username)) fail("관리용 아이디 형식을 확인해 주세요.");
      if (db.prepare("SELECT id FROM users WHERE email=? OR username=?").get(username, username))
        fail("이미 사용 중인 관리용 아이디입니다.", 409);
      const brandId = db.transaction(() => {
        const result = db.prepare(
          "INSERT INTO users(email,name,role,password_hash,brand_name,username) VALUES(?,?,'brand',?,?,?)",
        ).run(username, name, hashPassword(randomBytes(32).toString("base64url")), name, username);
        const id = Number(result.lastInsertRowid);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(admin.id, id, "managed_brand_create", JSON.stringify({ name, username }), Date.now());
        return id;
      })();
      return c.json({ id: brandId, name, username, managed: true }, 201);
    }),
  );
  app.put(
    "/api/work/admin/campaigns/:id/brand",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      const brandId = integer(Number(b.brand_id), "브랜드", 1);
      const brand = db.prepare("SELECT id FROM users WHERE id=? AND role='brand' AND suspended_at=0").get(brandId) as { id: number } | undefined;
      if (!brand) fail("활성 브랜드 계정을 선택해 주세요.");
      const campaign = campaignFor(db, id(c), admin, true);
      if (db.prepare("SELECT 1 FROM applications WHERE campaign_id=? LIMIT 1").get(campaign.id))
        fail("지원자가 있는 캠페인의 담당 브랜드는 변경할 수 없습니다.", 409);
      if (campaign.brand_id === brandId) return c.json({ success: true });
      db.transaction(() => {
        db.prepare("UPDATE campaigns SET brand_id=? WHERE id=?").run(brandId, campaign.id);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,'campaign_brand_change',?,?)")
          .run(admin.id, brandId, JSON.stringify({ campaign_id: campaign.id, previous_brand_id: campaign.brand_id }), Date.now());
        notify(db, brandId, `${campaign.title}: 담당 브랜드로 지정되었습니다.`, `/campaigns/${campaign.id}`);
      })();
      return c.json({ success: true });
    }),
  );
  app.put(
    "/api/work/campaigns/:id/details",
    wrap(async (c) => {
      const u = current(c),
        b = await body(c);
      db.transaction(() => {
        const campaign = campaignFor(db, id(c), u, true);
        const images = parseCampaignImages(db, b.images, campaign.id);
        if (campaign.status === "completed")
          fail("종료된 캠페인은 수정할 수 없습니다.", 409);
        const applicants = db
          .prepare(
            "SELECT influencer_id,status FROM applications WHERE campaign_id=?",
          )
          .all(campaign.id) as { influencer_id: number; status: string }[];
        const locked =
          !campaign.is_draft &&
          (applicants.length > 0 || campaign.status !== "recruiting");
        const title = text(b.title ?? campaign.title, "캠페인명", 2, 100),
          product = text(b.product ?? campaign.product, "제품", 2, 200),
          description = text(
            b.description ?? campaign.description,
            "제품 소개",
            10,
            4000,
          ),
          guidelines = text(
            b.guidelines ?? campaign.guidelines,
            "가이드라인",
            0,
            6000,
          ),
          capacity = integer(
            b.capacity ?? campaign.capacity,
            "모집 인원",
            1,
            500,
          );
        const selected = applicants.filter(
          (a) => !["applied", "rejected"].includes(a.status),
        ).length;
        if (capacity < selected)
          fail(
            "모집 인원은 이미 선정된 인원보다 작게 설정할 수 없습니다.",
            409,
          );
        const guidelinesUrl = productLink(
          b.guidelines_url ?? campaign.guidelines_url,
          "콘텐츠 가이드 링크",
        );
        if (!guidelinesUrl) text(guidelines, "가이드라인", 10, 6000);
        const url = productLink(b.product_url ?? campaign.product_url),
          payType = b.pay_type ?? campaign.pay_type,
          compensation = integer(
            b.compensation ?? campaign.compensation,
            "보상 금액",
            0,
            100_000_000,
          );
        if (
          !["paid", "gifted"].includes(payType) ||
          (payType === "paid" && compensation === 0)
        )
          fail("보상 유형과 유가 캠페인의 활동비를 확인해 주세요.");
        if (
          locked &&
          (payType !== campaign.pay_type ||
            compensation !== campaign.compensation)
        )
          fail(
            "지원자가 있거나 모집이 마감된 캠페인의 보상 조건은 변경할 수 없습니다.",
            409,
          );
        if (
          b.review_required !== undefined &&
          typeof b.review_required !== "boolean"
        )
          fail("초안 검수 설정을 확인해 주세요.");
        const review =
          b.review_required === undefined
            ? !!campaign.review_required
            : b.review_required;
        if (
          locked &&
          review !== !!campaign.review_required &&
          !(
            u.role === "admin" &&
            campaign.status === "recruiting" &&
            selected === 0
          )
        )
          fail(
            "선정자가 있거나 모집이 마감된 캠페인의 검수 방식은 변경할 수 없습니다. 지원자가 있는 경우 관리자만 변경할 수 있습니다.",
            409,
          );
        const startDate = b.recruit_start_date ?? campaign.recruit_start_date,
          endDate = b.recruit_date ?? campaign.recruit_date,
          draftDate = review
            ? (b.draft_date ?? campaign.draft_date)
            : (b.final_date ?? campaign.final_date),
          finalDate = b.final_date ?? campaign.final_date;
        const changed =
          startDate !== campaign.recruit_start_date ||
          endDate !== campaign.recruit_date ||
          draftDate !== campaign.draft_date ||
          finalDate !== campaign.final_date ||
          review !== !!campaign.review_required;
        let start = campaign.recruit_start,
          end = campaign.recruit_due,
          draft = campaign.draft_due,
          final = campaign.final_due;
        if (changed) {
          if (!campaign.is_draft && campaign.status !== "recruiting")
            fail(
              "모집 중이거나 비공개 초안인 캠페인만 일정을 변경할 수 있습니다.",
              409,
            );
          draft = deadline(draftDate);
          final = deadline(finalDate);
          ({ start, end } = recruitmentDates(
            startDate,
            endDate,
            draft,
            Date.now(),
            !campaign.import_key,
          ));
          if (review && final <= draft)
            fail("초안 마감 < 최종 마감 순서로 설정해 주세요.");
        }
        db.prepare(
          "UPDATE campaigns SET title=?,product=?,description=?,guidelines=?,capacity=?,pay_type=?,compensation=?,product_url=?,recruit_start_date=?,recruit_start=?,recruit_date=?,recruit_due=?,draft_date=?,draft_due=?,final_date=?,final_due=?,review_required=?,guidelines_url=? WHERE id=?",
        ).run(
          title,
          product,
          description,
          guidelines,
          capacity,
          payType,
          payType === "gifted" ? 0 : compensation,
          url,
          startDate,
          start,
          endDate,
          end,
          draftDate,
          draft,
          finalDate,
          final,
          review ? 1 : 0,
          guidelinesUrl,
          campaign.id,
        );
        if (
          guidelines !== campaign.guidelines ||
          guidelinesUrl !== campaign.guidelines_url ||
          finalDate !== campaign.final_date
        )
          db.prepare(
            "UPDATE applications SET participation_confirmed_at=0,participation_due=? WHERE campaign_id=? AND status='selected'",
          ).run(Date.now() + 259200000, campaign.id);
        if (b.publish === true) {
          if (!campaign.is_draft) fail("이미 공개된 캠페인입니다.", 409);
          recruitmentDates(
            startDate,
            endDate,
            draft,
            Date.now(),
            !campaign.import_key,
          );
          if (draft <= Date.now() || final <= Date.now())
            fail(
              "공개할 캠페인의 콘텐츠 제출 마감일은 미래 날짜로 설정해 주세요.",
            );
          if (final < draft || (review && final === draft))
            fail("캠페인 제출 일정을 확인해 주세요.");
          db.prepare("UPDATE campaigns SET is_draft=0,status=?,published_at=? WHERE id=?").run(
            end <= Date.now() ? "closed" : "recruiting",
            Date.now(),
            campaign.id,
          );
        }
        saveCampaignImages(db, campaign.id, images);
        const sources = { title, product, description, guidelines };
        for (const field of englishFields) {
          const value =
            b[field + "_en"] === undefined ||
            (sources[field] !== campaign[field] &&
              b[field + "_en"] === campaign[field + "_en"])
              ? sources[field] === campaign[field]
                ? campaign[field + "_en"]
                : ""
              : text(
                  b[field + "_en"],
                  "영어 " + field,
                  0,
                  field === "guidelines"
                    ? 12000
                    : field === "description"
                      ? 8000
                      : 400,
                );
          db.prepare(`UPDATE campaigns SET ${field}_en=? WHERE id=?`).run(
            value,
            campaign.id,
          );
        }
        if (
          title !== campaign.title ||
          product !== campaign.product ||
          description !== campaign.description ||
          guidelines !== campaign.guidelines ||
          guidelinesUrl !== campaign.guidelines_url ||
          url !== campaign.product_url ||
          capacity !== campaign.capacity ||
          changed
        ) {
          for (const a of applicants.filter(
            (a) => !["rejected", "completed", "no_show"].includes(a.status),
          ))
            notify(
              db,
              a.influencer_id,
              `${title}: 캠페인 정보가 수정되었습니다. 제품 소개와 가이드라인을 확인해 주세요.`,
              `/campaigns/${campaign.id}`,
            );
        }
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/campaigns/:id",
    wrap((c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u);
      const applications =
        u.role === "influencer"
          ? db
              .prepare(
                "SELECT * FROM applications WHERE campaign_id=? AND influencer_id=?",
              )
              .all(campaign.id, u.id)
          : db
              .prepare(
                `SELECT a.*,u.name AS influencer_name,u.email AS influencer_email,p.followers,p.tier,p.completed_count,p.onboarding_approved,p.no_show_count,p.social_url,p.nationality,(SELECT COUNT(*) FROM applications ongoing JOIN campaigns active_campaign ON active_campaign.id=ongoing.campaign_id WHERE active_campaign.deleted_at=0 AND ongoing.influencer_id=a.influencer_id AND ongoing.status NOT IN ('applied','rejected','completed','no_show')) AS active_count FROM applications a JOIN users u ON u.id=a.influencer_id JOIN influencer_profiles p ON p.user_id=a.influencer_id WHERE a.campaign_id=? ORDER BY p.completed_count DESC,a.id ASC`,
              )
              .all(campaign.id);
      return c.json({
        campaign: { ...campaign, images: campaignImages(db, campaign.id) },
        applications,
      });
    }),
  );
  app.get(
    "/api/work/campaigns/:id/images/:imageId",
    wrap((c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u);
      const imageId = integer(Number(c.req.param("imageId")), "사진 ID", 1);
      const row = db
        .prepare(
          "SELECT data FROM campaign_images WHERE id=? AND campaign_id=?",
        )
        .get(imageId, campaign.id) as { data: Buffer } | undefined;
      if (!row) fail("사진을 찾을 수 없습니다.", 404);
      return new Response(new Uint8Array(row!.data), {
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Disposition": c.req.query("download") === "1"
            ? `attachment; filename="campaign-${campaign.id}-reference-${imageId}.jpg"`
            : "inline",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }),
  );
  app.post(
    "/api/work/campaigns/:id/selection",
    wrap(async (c) => {
      const u = current(c),
        b = await body(c);
      return c.json(finalizeSelection(db, u, id(c), b.application_ids));
    }),
  );
  app.post(
    "/api/work/campaigns/:id/apply",
    wrap(async (c) => {
      const u = role(c, "influencer"),
        b = await body(c);
      const result = db.transaction(() => {
        const campaign = campaignFor(db, id(c), u),
          p = db
            .prepare("SELECT * FROM influencer_profiles WHERE user_id=?")
            .get(u.id) as any;
        if (p.blacklisted || p.blocked_until > Date.now())
          fail("노쇼 제재로 신규 캠페인 지원이 제한되어 있습니다.", 403);
        if (
          campaign.status !== "recruiting" ||
          campaign.recruit_due <= Date.now()
        )
          fail("모집이 마감된 캠페인입니다.", 409);
        if (campaign.recruit_start > Date.now())
          fail("아직 모집 시작 전입니다.", 409);
        if (
          b.secondary_use_consent !== true ||
          b.original_delivery_consent !== true
        )
          fail("2차 활용 및 고화질 원본 제공 동의가 필요합니다.");
        if (!p.phone) fail("먼저 내 프로필에 연락처를 입력해 주세요.");
        if (!profileComplete(p))
          fail(
            "캠페인 지원 전에 내 프로필에 SNS 계정과 팔로워 정보를 등록해 주세요.",
            409,
          );
        if (!campaignEligible(p))
          fail("홍보 인증 승인 후 캠페인에 지원할 수 있습니다.", 409);
        const previous = db
          .prepare(
            "SELECT id,status,withdrawn_at FROM applications WHERE campaign_id=? AND influencer_id=?",
          )
          .get(campaign.id, u.id) as
          | { id: number; status: string; withdrawn_at: number }
          | undefined;
        if (previous && !(previous.status === "rejected" && previous.withdrawn_at))
          fail("이미 지원한 캠페인입니다.", 409);
        const quota = applicationQuota(db, u.id, p.tier);
        if (!campaign.application_quota_exempt && quota.limit !== null && quota.used >= quota.limit)
          fail("동시 신청 한도에 도달했습니다. 기존 캠페인의 최종 SNS 링크를 제출한 뒤 추가 신청해 주세요.", 409);
        if (previous) {
          db.prepare(
            "UPDATE applications SET status='applied',withdrawn_at=0,consent_at=?,consent_version='secondary-and-original-v2',secondary_use_consent=1,original_delivery_consent=1,phone=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
          ).run(Date.now(), p.phone, previous.id);
          event(db, previous, u.id, "applied", "취소한 캠페인에 다시 지원했습니다.");
          notify(
            db,
            campaign.brand_id,
            `${campaign.title}: 지원자가 다시 지원했습니다.`,
            `/campaigns/${campaign.id}`,
          );
          return previous.id;
        }
        const r = db
          .prepare(
            "INSERT INTO applications(campaign_id,influencer_id,consent_at,phone,address,consent_version,secondary_use_consent,original_delivery_consent) VALUES(?,?,?,?,?,?,?,?)",
          )
          .run(
            campaign.id,
            u.id,
            Date.now(),
            p.phone,
            "",
            "secondary-and-original-v2",
            1,
            1,
          );
        event(
          db,
          { id: r.lastInsertRowid },
          u.id,
          "applied",
          "2차 저작물 활용 및 고화질 원본 제공에 동의",
        );
        notify(
          db,
          campaign.brand_id,
          `${campaign.title}: 새로운 지원자가 있습니다.`,
          `/campaigns/${campaign.id}`,
        );
        return Number(r.lastInsertRowid);
      })();
      return c.json({ id: result }, 201);
    }),
  );
  app.post(
    "/api/work/campaigns/:id/finalize-selection",
    wrap((c) => {
      const u = current(c), campaign = campaignFor(db, id(c), u, true);
      if (u.role !== "admin" && u.role !== "brand") fail("접근 권한이 없습니다.", 403);
      if (campaign.status !== "closed") fail("모집 마감 후 선정 결과를 확정해 주세요.", 409);
      const remaining = db.prepare("SELECT COUNT(*) AS count FROM applications WHERE campaign_id=? AND status='applied'").get(campaign.id) as { count: number };
      db.prepare("UPDATE campaigns SET selection_finalized_at=? WHERE id=? AND selection_finalized_at=0")
        .run(Date.now(), campaign.id);
      return c.json({ success: true, not_selected: remaining.count });
    }),
  );
  app.post(
    "/api/work/campaigns/:id/close",
    wrap(async (c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u, true),
        b = await body(c);
      if (campaign.status !== "recruiting")
        fail("모집 중인 캠페인만 마감할 수 있습니다.", 409);
      if (campaign.recruit_due > Date.now() && b.confirm_close !== true)
        fail("마감일 전 모집을 종료하려면 확인이 필요합니다.", 409);
      db.transaction(() => {
        db.prepare("UPDATE campaigns SET status='closed' WHERE id=?").run(
          campaign.id,
        );
        queueBrandCampaignClosedEmail(db, campaign.id);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_close',?,?)",
        ).run(
          u.id,
          JSON.stringify({
            campaign_id: campaign.id,
            recruit_date: campaign.recruit_date,
          }),
          Date.now(),
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.post(
    "/api/work/campaigns/:id/reopen",
    wrap((c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u, true);
      if (
        campaign.is_draft ||
        campaign.status !== "closed" ||
        campaign.recruit_due <= Date.now()
      )
        fail("모집 마감일이 남은 캠페인만 다시 열 수 있습니다.", 409);
      db.transaction(() => {
        db.prepare("UPDATE campaigns SET status='recruiting' WHERE id=?").run(
          campaign.id,
        );
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_reopen',?,?)",
        ).run(u.id, JSON.stringify({ campaign_id: campaign.id }), Date.now());
      })();
      return c.json({ success: true });
    }),
  );
  app.post(
    "/api/work/campaigns/:id/complete",
    wrap((c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u, true);
      db.transaction(() => {
        if (campaign.status !== "closed")
          fail("모집 마감 후 캠페인을 종료해 주세요.", 409);
        const active = db
          .prepare(
            "SELECT COUNT(*) AS count FROM applications WHERE campaign_id=? AND status NOT IN ('rejected','completed','no_show')",
          )
          .get(campaign.id) as any;
        if (active.count)
          fail("미처리 지원자와 진행 중인 참여자를 먼저 처리해 주세요.", 409);
        db.prepare("UPDATE campaigns SET status='completed' WHERE id=?").run(
          campaign.id,
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/applications",
    wrap((c) => {
      const u = current(c);
      if (u.role !== "influencer")
        fail("인플루언서만 접근할 수 있습니다.", 403);
      return c.json({
        applications: db
          .prepare(
            `SELECT a.*,c.selection_finalized_at,c.review_required,c.title,c.product,c.draft_date,c.final_date,c.recruit_date,u.name AS brand_name FROM applications a JOIN campaigns c ON c.id=a.campaign_id JOIN users u ON u.id=c.brand_id WHERE c.deleted_at=0 AND a.influencer_id=? ORDER BY a.id DESC`,
          )
          .all(u.id),
      });
    }),
  );
  app.get(
    "/api/work/applications/:id",
    wrap((c) => {
      const u = current(c),
        a = applicationFor(db, id(c), u);
      return c.json({
        application: {
          ...a,
          tracking_url: shippingTrackingUrl(a.carrier, a.tracking_number),
          content_links: (() => {
            const links = db.prepare("SELECT id,url FROM application_content_links WHERE application_id=? ORDER BY id").all(a.id) as { id: number; url: string }[];
            return links.length ? links : a.final_url ? [{ id: 0, url: a.final_url }] : [];
          })(),
        },
        events: db
          .prepare(
            "SELECT e.*,u.name AS actor_name FROM application_events e LEFT JOIN users u ON u.id=e.actor_id WHERE application_id=? ORDER BY e.id",
          )
          .all(a.id),
      });
    }),
  );
  app.post(
    "/api/work/admin/applications/:id/content-links",
    wrap(async (c) => {
      const admin = role(c, "admin"),
        b = await body(c);
      const a = applicationFor(db, id(c), admin);
      if (b.confirm_email?.toLowerCase() !== a.influencer_email.toLowerCase())
        fail("신청자 이메일을 확인해 주세요.", 409);
      const lateSubmission = Date.now() >= a.final_due;
      const unconfirmedOverride = b.allow_unconfirmed === true &&
        !a.participation_confirmed_at && !!a.address && !!a.phone &&
        !!a.secondary_use_consent && !!a.original_delivery_consent;
      const firstSubmission = !a.final_url && !a.review_required &&
        ["selected", "shipping"].includes(a.status) &&
        (!!a.participation_confirmed_at || unconfirmedOverride) &&
        a.campaign_status !== "completed" && (!lateSubmission || b.allow_late === true);
      if (!a.final_url && lateSubmission && b.allow_late !== true)
        fail("제출 기한이 지났습니다. 기한 경과 후 대리 등록을 명시해 주세요.", 409);
      if (a.campaign_deleted_at || (!firstSubmission && !["final_submitted", "completed"].includes(a.status)))
        fail("현재 단계에서는 최종 콘텐츠 링크를 등록할 수 없습니다.", 409);
      const url = externalLink(b.url, false);
      const result = db.transaction(() => {
        let links = db.prepare("SELECT url FROM application_content_links WHERE application_id=? ORDER BY id").all(a.id) as { url: string }[];
        if (!links.length && a.final_url) {
          db.prepare("INSERT INTO application_content_links(application_id,url,created_at,updated_at) VALUES(?,?,?,?)")
            .run(a.id, a.final_url, Date.now(), Date.now());
          links = [{ url: a.final_url }];
        }
        if (links.some((link) => link.url === url)) return { success: true, already_exists: true, count: links.length };
        if (links.length >= 3) fail("최종 콘텐츠 링크는 캠페인당 최대 3개까지 제출할 수 있습니다.", 409);
        db.prepare("INSERT INTO application_content_links(application_id,url,created_at,updated_at) VALUES(?,?,?,?)")
          .run(a.id, url, Date.now(), Date.now());
        db.prepare("UPDATE applications SET final_url=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(links[0]?.url ?? url, firstSubmission ? "final_submitted" : a.status, a.id);
        event(db, a, admin.id, firstSubmission ? "final_submitted" : a.status,
          firstSubmission ? `관리자가 참여자 요청으로 최종 SNS 게시물 링크를 ${lateSubmission ? "기한 경과 후 " : ""}${unconfirmedOverride ? "참여 확인 미완료 상태에서 " : ""}대리 등록했습니다.` : "관리자가 최종 SNS 게시물 링크를 추가했습니다.", url);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(admin.id, a.influencer_id, "application_content_link_add", `application:${a.id};url:${url}`, Date.now());
        if (firstSubmission) {
          notify(db, a.brand_id, `${a.title}: 최종 SNS 게시물 링크가 제출되었습니다.`, `/campaigns/${a.campaign_id}`);
          notify(db, a.influencer_id, `${a.title}: 운영사가 최종 SNS 게시물 링크를 등록했습니다.`, `/applications/${a.id}`);
        }
        return { success: true, already_exists: false, count: links.length + 1 };
      })();
      return c.json(result);
    }),
  );
  app.patch(
    "/api/work/admin/applications/:id/content-links/:linkId",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      const a = applicationFor(db, id(c), admin);
      if (b.confirm_email?.trim().toLowerCase() !== a.influencer_email.toLowerCase())
        fail("신청자 이메일을 확인해 주세요.", 409);
      const linkId = integer(Number(c.req.param("linkId")), "콘텐츠 링크 ID", 1);
      const url = externalLink(b.url, false);
      const result = db.transaction(() => {
        const link = db.prepare("SELECT id,url FROM application_content_links WHERE id=? AND application_id=?")
          .get(linkId, a.id) as { id: number; url: string } | undefined;
        if (!link) throw new WorkflowError("수정할 링크를 찾을 수 없습니다.", 404);
        if (link.url === url) return { success: true, already_exists: true };
        if (db.prepare("SELECT 1 FROM application_content_links WHERE application_id=? AND url=? AND id!=?").get(a.id,url,linkId))
          fail("이미 등록된 링크입니다.", 409);
        db.prepare("UPDATE application_content_links SET url=?,updated_at=? WHERE id=?")
          .run(url,Date.now(),linkId);
        const first = db.prepare("SELECT url FROM application_content_links WHERE application_id=? ORDER BY id LIMIT 1")
          .get(a.id) as { url: string };
        db.prepare("UPDATE applications SET final_url=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(first.url,a.id);
        event(db,a,admin.id,a.status,"관리자가 참여자 요청으로 최종 SNS 게시물 링크를 수정했습니다.",url);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(admin.id,a.influencer_id,"application_content_link_edit",`application:${a.id};link:${linkId};url:${url}`,Date.now());
        return { success: true, already_exists: false };
      })();
      return c.json(result);
    }),
  );
  app.post(
    "/api/work/admin/applications/:id/reopen-participation",
    wrap(async (c) => {
      const admin = role(c, "admin"),
        b = await body(c),
        a = applicationFor(db, id(c), admin),
        now = Date.now();
      if (b.confirm_email?.trim().toLowerCase() !== a.influencer_email.toLowerCase())
        fail("신청자 이메일을 확인해 주세요.", 409);
      if (a.campaign_deleted_at || a.status !== "selected" || a.participation_confirmed_at || a.tracking_number)
        fail("참여 확인을 다시 열 수 없는 신청입니다.", 409);
      if (a.final_due <= now)
        fail("최종 제출 마감일이 지났습니다. 먼저 캠페인 마감일을 연장해 주세요.", 409);
      if (a.participation_due >= now)
        return c.json({ success: true, already_open: true, participation_due: a.participation_due });
      const due = Math.min(now + 259200000, a.final_due);
      db.transaction(() => {
        db.prepare("UPDATE applications SET participation_due=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(due, a.id);
        event(db, a, admin.id, "selected", "운영사가 참여 확인 기한을 다시 열었습니다. 최종 제출 마감 전까지 배송지와 필수 항목을 확인해 주세요.");
        notify(db, a.influencer_id,
          `${a.title}: 참여 확인을 다시 할 수 있습니다. ${a.final_date}까지 배송지와 필수 항목을 확인하고 최종 콘텐츠 링크를 제출해 주세요.`,
          `/applications/${a.id}`);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(admin.id, a.influencer_id, "application_participation_reopen", `application:${a.id};due:${due}`, now);
      })();
      return c.json({ success: true, already_open: false, participation_due: due });
    }),
  );
  app.post(
    "/api/work/admin/applications/:id/withdraw",
    wrap(async (c) => {
      const admin = role(c, "admin"),
        b = await body(c);
      const a = applicationFor(db, id(c), admin);
      if (b.confirm_email?.toLowerCase() !== a.influencer_email.toLowerCase())
        fail("신청자 이메일을 확인해 주세요.", 409);
      if (a.campaign_deleted_at || a.status !== "selected" || a.tracking_number || a.draft_url || a.final_url || db.prepare("SELECT 1 FROM application_content_links WHERE application_id=?").get(a.id))
        fail("배송 전 선정 상태의 신청만 참여 취소할 수 있습니다.", 409);
      const reason = b.reason === undefined ? "" : text(b.reason,"취소 사유",5,1000);
      db.transaction(() => {
        const now = Date.now();
        db.prepare("UPDATE applications SET status='rejected',participation_confirmed_at=0,withdrawn_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .run(now, a.id);
        event(db, a, admin.id, "withdrawn", reason || "선정자가 참여하지 않겠다고 알려 운영사가 참여 확인을 취소했습니다.");
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(admin.id, a.influencer_id, "application_withdraw", `application:${a.id};penalty:none${reason?`;reason:${reason}`:""}`, now);
      })();
      return c.json({ success: true, penalty_applied: false });
    }),
  );
  app.post(
    "/api/work/admin/applications/:id/unselect",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      const a = applicationFor(db, id(c), admin);
      if (b.confirm_email?.trim().toLowerCase() !== a.influencer_email.toLowerCase())
        fail("신청자 이메일을 확인해 주세요.", 409);
      if (a.campaign_deleted_at || a.campaign_status === "completed" || a.status !== "selected" || a.tracking_number || a.final_url)
        fail("배송 또는 콘텐츠 제출 전의 선정 상태만 취소할 수 있습니다.", 409);
      db.transaction(() => {
        const now = Date.now();
        db.prepare("UPDATE applications SET status='rejected',participation_confirmed_at=0,participation_due=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(a.id);
        db.prepare("UPDATE email_outbox SET status='failed',last_error='selection_revoked' WHERE application_id=? AND status='pending'").run(a.id);
        event(db, a, admin.id, "rejected", "운영사가 캠페인 선정을 취소했습니다.");
        notify(db, a.influencer_id, `${a.title}: 캠페인 선정이 취소되었습니다.`, `/applications/${a.id}`);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(admin.id, a.influencer_id, "application_unselect", `application:${a.id}`, now);
      })();
      return c.json({ success: true });
    }),
  );
  app.post(
    "/api/work/applications/:id/action",
    wrap(async (c) => {
      const u = current(c),
        b = await body(c);
      db.transaction(() => {
        const a = applicationFor(db, id(c), u);
        if (a.campaign_deleted_at)
          fail("삭제된 캠페인은 진행할 수 없습니다.", 409);
        const brand =
          u.role === "admin" || (u.role === "brand" && u.id === a.brand_id);
        const influencer = u.role === "influencer" && u.id === a.influencer_id;
        const requireState = (states: string[], allowCompletedCampaign = false) => {
          if (!states.includes(a.status) || (!allowCompletedCampaign && a.campaign_status === "completed"))
            fail("현재 단계에서는 이 작업을 할 수 없습니다.", 409);
        };
        let status = a.status,
          note = "",
          link = "";
        switch (b.action) {
          case "select": {
            if (!brand) fail("접근 권한이 없습니다.", 403);
            finalizeSelection(db, u, a.campaign_id, [a.id]);
            return;
          }
          case "reject":
            if (!brand) fail("접근 권한이 없습니다.", 403);
            requireState(["applied"]);
            status = "rejected";
            note =
              typeof b.note === "string"
                ? text(b.note, "반려 사유", 0, 1000)
                : "지원이 반려되었습니다.";
            break;
          case "withdraw":
            if (!influencer) fail("본인의 지원만 취소할 수 있습니다.", 403);
            requireState(["applied"]);
            status = "rejected";
            note = "지원자가 선정 전에 지원을 취소했습니다.";
            db.prepare("UPDATE applications SET withdrawn_at=? WHERE id=?").run(
              Date.now(),
              a.id,
            );
            break;
          case "address": {
            const admin = u.role === "admin";
            if (!influencer && !admin) fail("접근 권한이 없습니다.", 403);
            if (admin && b.confirm_email !== a.influencer_email)
              fail("배송지를 변경할 계정의 이메일을 확인해 주세요.", 409);
            requireState(["selected"]);
            if (!admin && a.participation_due > 0 && Date.now() >= a.participation_due)
              fail("참여 확인 기한이 지나 배송지를 저장할 수 없습니다. 운영사에 문의해 주세요.", 409);
            if (
              !admin &&
              a.consent_version.startsWith("external-form-v2") &&
              (!a.secondary_use_consent || !a.original_delivery_consent)
            )
              fail("배송지 등록 전에 필수 동의를 확인해 주세요.", 409);
            if (
              !admin &&
              (b.participation_confirmed !== true ||
                b.guidelines_confirmed !== true ||
                b.deadline_confirmed !== true)
            )
              fail(
                "참여 의사, 콘텐츠 가이드, 기한 내 업로드를 모두 확인해 주세요.",
              );
            const recipient = text(b.recipient_name, "수령인", 2, 60),
              phone = text(b.phone, "연락처", 8, 30),
              postal = text(b.postal_code, "우편번호", 3, 12),
              address = text(b.address, "주소", 5, 200),
              detail = text(b.address_detail ?? "", "상세주소", 0, 150);
            if (
              !/^[+0-9 ()-]{8,30}$/.test(phone) ||
              !/^[A-Za-z0-9 -]{3,12}$/.test(postal)
            )
              fail("연락처·우편번호 형식을 확인해 주세요.");
            db.prepare(
              "UPDATE applications SET recipient_name=?,phone=?,postal_code=?,address=?,address_detail=?,shipping_address_at=?,participation_confirmed_at=CASE WHEN ? THEN ? ELSE participation_confirmed_at END WHERE id=?",
            ).run(
              recipient,
              phone,
              postal,
              address,
              detail,
              Date.now(),
              !admin ? 1 : 0,
              Date.now(),
              a.id,
            );
            note = admin
              ? "운영사가 배송지를 수정했습니다."
              : "배송지가 등록되었습니다.";
            if (admin)
              db.prepare(
                "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
              ).run(
                u.id,
                a.influencer_id,
                "shipping_address_edit",
                `application:${a.id}`,
                Date.now(),
              );
            break;
          }
          case "ship": {
            if (!brand) fail("접근 권한이 없습니다.", 403);
            requireState(["selected", "shipping", "final_submitted"]);
            if (a.status === "selected" && !a.participation_confirmed_at)
              fail("인플루언서의 캠페인 참여 확인이 필요합니다.", 409);
            if (
              a.consent_version.startsWith("external-form-v2") &&
              (!a.secondary_use_consent || !a.original_delivery_consent)
            )
              fail("발송 전에 필수 동의가 필요합니다.", 409);
            if (!a.address || !a.phone)
              fail("선정자가 배송지를 먼저 등록해야 합니다.", 409);
            const carrier = text(b.carrier, "택배사", 2, 40),
              tracking = text(b.tracking_number, "송장번호", 5, 40);
            if (!/^[A-Za-z0-9-]+$/.test(tracking))
              fail("송장번호 형식을 확인해 주세요.");
            db.prepare(
              "UPDATE applications SET carrier=?,tracking_number=? WHERE id=?",
            ).run(carrier, tracking, a.id);
            status = a.status === "final_submitted" ? "final_submitted" : "shipping";
            note = `${carrier} · ${tracking}`;
            break;
          }
          case "draft": {
            if (!influencer) fail("접근 권한이 없습니다.", 403);
            requireState(["shipping", "revision_requested"], true);
            if (!a.review_required)
              fail("이 캠페인은 초안 검수를 진행하지 않습니다.", 409);
            if (b.public_confirmed !== true)
              fail(
                "링크가 있는 모든 사용자에게 보기 권한을 허용했는지 확인해 주세요.",
              );
            link = externalLink(b.url, true);
            status = "draft_submitted";
            note = "초안 링크가 제출되었습니다.";
            db.prepare(
              "UPDATE applications SET draft_url=?,feedback=? WHERE id=?",
            ).run(link, "", a.id);
            break;
          }
          case "revision": {
            if (!brand) fail("접근 권한이 없습니다.", 403);
            requireState(["draft_submitted"], true);
            note = text(b.feedback, "수정 요청 사유", 5, 3000);
            const due = deadline(b.revision_date);
            if (due <= Date.now())
              fail("수정 마감일은 미래 날짜여야 합니다.");
            db.prepare(
              "UPDATE applications SET feedback=?,revision_due=? WHERE id=?",
            ).run(note, due, a.id);
            status = "revision_requested";
            break;
          }
          case "approve":
            if (!brand) fail("접근 권한이 없습니다.", 403);
            requireState(["draft_submitted"], true);
            status = "draft_approved";
            note = "초안 승인 완료. SNS 업로드 후 최종 URL을 제출해 주세요.";
            break;
          case "extend": {
            if (!brand) fail("접근 권한이 없습니다.", 403);
            requireState([
              "draft_submitted",
              "final_submitted",
              "draft_approved",
            ]);
            // Campaign-wide final deadline extension, never retroactively removes penalties.
            const due = deadline(b.final_date),
              campaign = campaignFor(db, a.campaign_id, u, true);
            if (due <= campaign.final_due || due <= Date.now())
              fail("현재 최종 마감보다 늦은 미래 날짜를 입력해 주세요.");
            db.prepare(
              "UPDATE campaigns SET final_date=?,final_due=? WHERE id=?",
            ).run(b.final_date, due, a.campaign_id);
            const participants = db
              .prepare(
                "SELECT influencer_id,id FROM applications WHERE campaign_id=? AND status NOT IN ('rejected','completed','no_show')",
              )
              .all(a.campaign_id) as any[];
            for (const p of participants)
              notify(
                db,
                p.influencer_id,
                `${a.title}: 최종 마감이 ${b.final_date}로 연장되었습니다.`,
                `/applications/${p.id}`,
              );
            note = `최종 마감 연장: ${b.final_date}`;
            break;
          }
          case "final":
            if (!influencer) fail("접근 권한이 없습니다.", 403);
            requireState(a.review_required ? ["draft_approved", "final_submitted", "completed"] : ["selected", "shipping", "draft_submitted", "revision_requested", "draft_approved", "final_submitted", "completed"], true);
            if (a.status === "selected" && !a.participation_confirmed_at)
              fail("먼저 배송지와 캠페인 참여 의사를 확인해 주세요.", 409);
            link = externalLink(b.url, false);
            if (a.final_url && !db.prepare("SELECT 1 FROM application_content_links WHERE application_id=?").get(a.id))
              db.prepare("INSERT INTO application_content_links(application_id,url,created_at,updated_at) VALUES(?,?,?,?)").run(a.id, a.final_url, Date.now(), Date.now());
            if (b.link_id !== undefined && b.link_id !== "") {
              let linkId = integer(Number(b.link_id), "콘텐츠 링크 ID", 0);
              if (linkId === 0)
                linkId = (db.prepare("SELECT id FROM application_content_links WHERE application_id=? ORDER BY id LIMIT 1").get(a.id) as { id: number }).id;
              const updated = db.prepare("UPDATE application_content_links SET url=?,updated_at=? WHERE id=? AND application_id=?")
                .run(link, Date.now(), linkId, a.id);
              if (!updated.changes) fail("수정할 링크를 찾을 수 없습니다.", 404);
              note = "최종 SNS 게시물 링크가 수정되었습니다.";
            } else {
              const count = (db.prepare("SELECT COUNT(*) AS count FROM application_content_links WHERE application_id=?").get(a.id) as { count: number }).count;
              if (count >= 3) fail("최종 콘텐츠 링크는 캠페인당 최대 3개까지 제출할 수 있습니다.", 409);
              db.prepare("INSERT INTO application_content_links(application_id,url,created_at,updated_at) VALUES(?,?,?,?)")
                .run(a.id, link, Date.now(), Date.now());
              note = "최종 SNS 게시물 링크가 추가되었습니다.";
            }
            const first = db.prepare("SELECT url FROM application_content_links WHERE application_id=? ORDER BY id LIMIT 1").get(a.id) as { url: string };
            db.prepare("UPDATE applications SET final_url=? WHERE id=?").run(first.url, a.id);
            if (a.status !== "completed") status = "final_submitted";
            break;
          case "no_show": {
            if (u.role !== "admin") fail("운영사만 노쇼를 처리할 수 있습니다.", 403);
            requireState(["selected", "shipping", "revision_requested", "draft_approved"]);
            if (a.final_url) fail("이미 최종 콘텐츠를 제출한 참여자입니다.", 409);
            if (b.confirm_email?.trim().toLowerCase() !== a.influencer_email.toLowerCase())
              fail("노쇼 처리할 계정의 이메일을 확인해 주세요.", 409);
            const reason = text(b.note, "노쇼 처리 사유", 5, 1000),
              rules = db.prepare("SELECT penalty_days,blacklist_after FROM workflow_settings WHERE id=1").get() as { penalty_days: number; blacklist_after: number },
              now = Date.now();
            db.prepare(`UPDATE influencer_profiles SET no_show_count=no_show_count+1,
              blocked_until=MAX(blocked_until,?),
              blacklisted=CASE WHEN no_show_count+1>=? THEN 1 ELSE blacklisted END WHERE user_id=?`)
              .run(now + rules.penalty_days * 86400_000, rules.blacklist_after, a.influencer_id);
            recalculateTier(db, a.influencer_id);
            db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
              .run(u.id, a.influencer_id, "application_no_show", `application:${a.id};reason:${reason}`, now);
            status = "no_show";
            note = `운영사 노쇼 처리: ${reason}`;
            notify(db, a.brand_id, `${a.title}: 운영사가 노쇼를 처리했습니다.`, `/campaigns/${a.campaign_id}`);
            break;
          }
          case "restore_no_show": {
            if (u.role !== "admin") fail("운영사만 노쇼 처리를 취소할 수 있습니다.", 403);
            requireState(["no_show"]);
            if (b.confirm_email?.trim().toLowerCase() !== a.influencer_email.toLowerCase())
              fail("노쇼 처리를 취소할 계정의 이메일을 확인해 주세요.", 409);
            restoreNoShow(a, u, text(b.note, "노쇼 취소 사유", 5, 1000));
            return;
          }
          case "complete": {
            if (!brand) fail("접근 권한이 없습니다.", 403);
            requireState(["final_submitted"]);
            const views = integer(b.views, "확인한 조회수", 0, 1_000_000_000);
            if (typeof b.best !== "boolean") fail("Best 여부를 확인해 주세요.");
            db.prepare("UPDATE applications SET views=?,best=? WHERE id=?").run(
              views,
              b.best ? 1 : 0,
              a.id,
            );
            db.prepare(
              "UPDATE influencer_profiles SET completed_count=completed_count+1,total_views=total_views+? WHERE user_id=?",
            ).run(views, a.influencer_id);
            recalculateTier(db, a.influencer_id);
            status = "completed";
            note = `활동 완료 · 조회수 ${views}${b.best ? " · Best" : ""}`;
            break;
          }
          default:
            fail("알 수 없는 작업입니다.");
        }
        db.prepare(
          "UPDATE applications SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        ).run(status, a.id);
        event(db, a, u.id, b.action === "withdraw" ? "withdrawn" : status, note, link);
        if (b.action === "select") queueSelectionEmail(db, a.id);
        notify(
          db,
          influencer ? a.brand_id : a.influencer_id,
          `${a.title}: ${note || status}`,
          influencer ? `/campaigns/${a.campaign_id}` : `/applications/${a.id}`,
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/admin/email",
    wrap((c) => {
      role(c, "admin");
      return c.json(emailStatus(db));
    }),
  );
  app.get(
    "/api/work/admin/campaigns/:id/brand-selection-email",
    wrap((c) => {
      const admin = role(c, "admin");
      const campaign = campaignFor(db, id(c), admin, true);
      const email = db.prepare(`SELECT id,recipient,subject,status,created_at,sent_at,last_error
        FROM email_outbox WHERE event_key=?`).get(`brand_campaign_closed:${campaign.id}`);
      return c.json({ campaign_id: campaign.id, email: email || null });
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/brand-selection-email",
    wrap((c) => {
      const admin = role(c, "admin");
      const campaign = campaignFor(db, id(c), admin, true);
      const queued = queueBrandCampaignClosedEmail(db, campaign.id);
      const email = db.prepare(`SELECT id,recipient,subject,status,created_at,sent_at,last_error
        FROM email_outbox WHERE event_key=?`).get(`brand_campaign_closed:${campaign.id}`);
      return c.json({ campaign_id: campaign.id, queued, email: email || null });
    }),
  );
  app.get(
    "/api/work/admin/campaigns/:id/brand-selection-reminder",
    wrap((c) => {
      const admin = role(c, "admin");
      const campaign = campaignFor(db, id(c), admin, true);
      const email = db.prepare(`SELECT id,recipient,subject,status,created_at,sent_at,last_error
        FROM email_outbox WHERE event_key=?`).get(`brand_campaign_reminder:${campaign.id}`);
      return c.json({ campaign_id: campaign.id, email: email || null });
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/brand-selection-reminder",
    wrap((c) => {
      const admin = role(c, "admin");
      const campaign = campaignFor(db, id(c), admin, true);
      const queued = queueBrandSelectionReminderEmail(db, campaign.id);
      const email = db.prepare(`SELECT id,recipient,subject,status,created_at,sent_at,last_error
        FROM email_outbox WHERE event_key=?`).get(`brand_campaign_reminder:${campaign.id}`);
      return c.json({ campaign_id: campaign.id, queued, email: email || null });
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/brand-custom-email",
    wrap(async (c) => {
      const admin = role(c, "admin"), campaign = campaignFor(db, id(c), admin, true), b = await body(c);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const batchKey = text(b.batch_key, "발송 키", 8, 80);
      if (!/^[a-z0-9-]+$/.test(batchKey)) fail("발송 키 형식을 확인해 주세요.");
      const subject = text(b.subject, "제목", 5, 180);
      const message = text(b.body, "본문", 20, 12000);
      const recipient = db.prepare(`SELECT u.email,u.username,
        (SELECT MIN(id) FROM applications WHERE campaign_id=?) AS application_id
        FROM users u WHERE u.id=? AND u.role='brand' AND u.suspended_at=0`)
        .get(campaign.id, campaign.brand_id) as {email:string;username:string|null;application_id:number|null}|undefined;
      if (!recipient) return fail("발송 가능한 브랜드 담당자 계정이 없습니다.", 409);
      if (!recipient.application_id || recipient.email === recipient.username ||
          !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(recipient.email) ||
          db.prepare("SELECT 1 FROM blocked_emails WHERE email=lower(?)").get(recipient.email))
        fail("발송 가능한 브랜드 담당자 계정이 없습니다.", 409);
      if (String(b.expected_email || "").toLowerCase() !== recipient.email.toLowerCase())
        fail("담당자 이메일이 변경됐습니다.", 409);
      const eventKey = `brand_custom:${campaign.id}:${batchKey}`;
      const existing = db.prepare("SELECT id,status,recipient,last_error FROM email_outbox WHERE event_key=?")
        .get(eventKey);
      if (b.dry_run !== false)
        return c.json({campaign_id:campaign.id,recipient:recipient.email,subject,body:message,existing:existing || null});
      if (existing) fail("이미 발송 등록된 메일입니다.", 409);
      const now = Date.now();
      const result = db.transaction(() => {
        const insert = db.prepare(`INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`).run(recipient.application_id,eventKey,recipient.email,subject,`${message}\n\n`,now,now);
        if (!insert.changes) fail("이미 발송 등록된 메일입니다.", 409);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,'brand_custom_email',?,?)")
          .run(admin.id,campaign.brand_id,JSON.stringify({campaign_id:campaign.id,batch_key:batchKey}),now);
        return insert.lastInsertRowid;
      })();
      return c.json({id:result,campaign_id:campaign.id,recipient:recipient.email,status:"pending"});
    }),
  );
  app.get(
    "/api/work/admin/campaigns/:id/brand-custom-email/:batchKey",
    wrap((c) => {
      const admin = role(c, "admin"), campaign = campaignFor(db, id(c), admin, true);
      const batchKey = text(c.req.param("batchKey"), "발송 키", 8, 80);
      if (!/^[a-z0-9-]+$/.test(batchKey)) fail("발송 키 형식을 확인해 주세요.");
      const email = db.prepare("SELECT id,recipient,subject,status,sent_at,last_error FROM email_outbox WHERE event_key=?")
        .get(`brand_custom:${campaign.id}:${batchKey}`);
      return c.json({campaign_id:campaign.id,email:email || null});
    }),
  );
  app.post(
    "/api/work/admin/targeted-email",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 발송할 수 있습니다.", 403);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const batchKey = text(b.batch_key, "발송 키", 8, 80);
      if (!/^[a-z0-9-]+$/.test(batchKey)) fail("발송 키 형식을 확인해 주세요.");
      if (!Array.isArray(b.user_ids) || b.user_ids.length < 1 || b.user_ids.length > 100)
        fail("발송 대상은 1~100명이어야 합니다.");
      const ids = b.user_ids.map((value: unknown) => integer(value, "인플루언서 ID", 1));
      if (new Set(ids).size !== ids.length) fail("발송 대상이 중복되었습니다.");
      const subject = text(b.subject, "제목", 5, 180);
      const message = text(b.body, "본문", 20, 12000);
      const htmlBody = b.html_body === undefined ? "" : text(b.html_body, "HTML 본문", 20, 200000);
      if (htmlBody && (/<\s*(script|iframe|object|embed|form)\b/i.test(htmlBody) || /\bon[a-z]+\s*=/i.test(htmlBody) || /(?:javascript|data):/i.test(htmlBody)))
        fail("HTML 본문에는 안전한 서식과 HTTPS 이미지 링크만 사용할 수 있습니다.");
      const recipients = ids.map((userId: number) => {
        const row = db.prepare(`SELECT u.id,u.email FROM users u
          WHERE u.id=? AND u.role='influencer' AND u.suspended_at=0
            AND (u.username IS NULL OR u.email!=u.username)
            AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))`)
          .get(userId) as { id: number; email: string } | undefined;
        if (!row || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(row.email))
          fail("발송 불가 계정이 포함되어 있습니다.", 409);
        return row;
      });
      if (!Array.isArray(b.expected_emails) || b.expected_emails.length !== recipients.length ||
          recipients.some((row: { email: string }, i: number) => row.email.toLowerCase() !== b.expected_emails[i]?.toLowerCase()))
        fail("발송 대상 이메일이 변경되었습니다.", 409);
      const prefix = `targeted:${batchKey}:`;
      const existing = (db.prepare("SELECT COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE ?")
        .get(`${prefix}%`) as { count: number }).count;
      const now = Date.now();
      const scheduledAt = b.scheduled_at === undefined ? now : b.scheduled_at;
      if (!Number.isSafeInteger(scheduledAt) || scheduledAt < now - 60_000 || scheduledAt > now + 7 * 86400_000)
        fail("발송 예약 시간은 현재부터 7일 이내여야 합니다.");
      if (b.dry_run !== false)
        return c.json({ count: recipients.length, recipients, existing, subject, body: message, html_body: htmlBody, scheduled_at: scheduledAt });
      if (integer(b.expected_count, "발송 대상 인원", 1, 100) !== recipients.length || existing)
        fail("발송 대상이 변경되었거나 이미 예약되었습니다.", 409);
      db.transaction(() => {
        const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,html_body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?,?)`);
        for (const row of recipients)
          insert.run(row.id, `${prefix}${row.id}`, row.email, subject, message, htmlBody, scheduledAt, now);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'targeted_email',?,?)")
          .run(admin.id, JSON.stringify({ batch_key: batchKey, user_ids: ids, count: recipients.length, scheduled_at: scheduledAt }), now);
      })();
      return c.json({ queued: recipients.length, batch_key: batchKey, scheduled_at: scheduledAt });
    }),
  );
  app.post(
    "/api/work/admin/targeted-email/cancel",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 취소할 수 있습니다.", 403);
      const batchKey = text(b.batch_key, "발송 키", 8, 80);
      if (!/^[a-z0-9-]+$/.test(batchKey)) fail("발송 키 형식을 확인해 주세요.");
      const prefix = `targeted:${batchKey}:%`;
      const cancelled = db.prepare("UPDATE broadcast_email_outbox SET status='failed',last_error='operator_cancelled' WHERE event_key LIKE ? AND status='pending'")
        .run(prefix).changes;
      const statuses = db.prepare("SELECT status,COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE ? GROUP BY status")
        .all(prefix);
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'targeted_email_cancel',?,?)")
        .run(admin.id, JSON.stringify({ batch_key: batchKey, cancelled }), Date.now());
      return c.json({ cancelled, statuses });
    }),
  );
  app.get(
    "/api/work/admin/targeted-email/status/:batchKey",
    wrap((c) => {
      const admin = role(c, "admin");
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 조회할 수 있습니다.", 403);
      const batchKey = text(c.req.param("batchKey"), "발송 키", 8, 80);
      if (!/^[a-z0-9-]+$/.test(batchKey)) fail("발송 키 형식을 확인해 주세요.");
      const recipients = db.prepare("SELECT user_id,recipient,status,last_error,provider_id,sent_at FROM broadcast_email_outbox WHERE event_key LIKE ? ORDER BY id")
        .all(`targeted:${batchKey}:%`);
      return c.json({ batch_key: batchKey, recipients });
    }),
  );
  app.get(
    "/api/work/admin/targeted-email/report/:batchPrefix",
    wrap((c) => {
      role(c, "admin");
      const batchPrefix = text(c.req.param("batchPrefix"), "발송 키 접두사", 8, 80);
      if (!/^[a-z0-9-]+$/.test(batchPrefix)) fail("발송 키 형식을 확인해 주세요.");
      const pattern = `targeted:${batchPrefix}%`;
      const statuses = db.prepare(`SELECT status,COUNT(*) AS count FROM broadcast_email_outbox
        WHERE event_key LIKE ? GROUP BY status`).all(pattern);
      const results = db.prepare(`WITH sent AS (
          SELECT user_id,MIN(sent_at) AS sent_at FROM broadcast_email_outbox
          WHERE event_key LIKE ? AND status='sent' AND sent_at IS NOT NULL GROUP BY user_id
        ), applied AS (
          SELECT s.user_id,COUNT(DISTINCT e.application_id) AS applications
          FROM sent s JOIN applications a ON a.influencer_id=s.user_id
          JOIN application_events e ON e.application_id=a.id AND e.status='applied' AND e.created_at>=s.sent_at
          GROUP BY s.user_id
        ) SELECT
          (SELECT COUNT(*) FROM sent) AS sent_recipients,
          (SELECT COUNT(*) FROM applied) AS applied_recipients,
          COALESCE((SELECT SUM(applications) FROM applied),0) AS applications_after_send`).get(pattern) as {
            sent_recipients: number; applied_recipients: number; applications_after_send: number;
          };
      return c.json({ batch_prefix: batchPrefix, statuses, ...results });
    }),
  );
  app.post(
    "/api/work/admin/november-campaign-update",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 발송할 수 있습니다.", 403);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const recipients = (db.prepare(`SELECT u.id,u.email FROM users u
        WHERE u.role='influencer' AND u.suspended_at=0 AND (u.username IS NULL OR u.email!=u.username)
          AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))
        ORDER BY u.id`).all() as { id: number; email: string }[])
        .filter(u => /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(u.email));
      const existing = db.prepare("SELECT COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE 'campaign-update-2026-11-09:%'").get() as { count: number };
      const today = Math.ceil(recipients.length / 2);
      if (b.dry_run !== false)
        return c.json({ count: recipients.length, today, tomorrow: recipients.length - today, existing: existing.count });
      const expected = integer(b.expected_count, "발송 대상 인원", 1, 2000);
      if (expected !== recipients.length || existing.count)
        fail("발송 대상이 변경되었거나 이미 예약되었습니다.", 409);
      const now = Date.now();
      const kstDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
      if (kstDate !== "2026-11-09") fail("오늘 발송 예약 가능 시간이 지났습니다.", 409);
      const tomorrow = Date.parse("2026-11-10T19:00:00+09:00");
      const subject = "Which campaign will you apply for next? 💜 / 이번엔 어떤 캠페인에 지원해 볼까요? 💜";
      const message = `English\n\nHi creators!\n\nNew campaigns are up on Seoul Scent. Have a look around, and if a product or experience catches your eye, apply for a project that fits your channel.\n\n👉 Explore the campaigns: https://seoul-scent.onrender.com/campaigns\n\nPlease check each campaign’s requirements and deadline before applying. We can’t wait to see what you create next! ✨\n\nThe Seoul Scent Team\n\n--------------------\n\n한국어\n\n안녕하세요, 크리에이터 여러분!\n\n서울센트에 새로운 캠페인들이 올라왔어요. 관심 가는 제품이나 체험이 있다면 둘러보시고, 내 채널과 잘 맞는 프로젝트에 지원해 보세요.\n\n👉 캠페인 둘러보기: https://seoul-scent.onrender.com/campaigns\n\n지원하시기 전에 각 캠페인의 조건과 마감일을 확인해 주세요. 여러분의 다음 콘텐츠가 기대됩니다! ✨\n\n서울센트 팀 드림`;
      db.transaction(() => {
        const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`);
        recipients.forEach((u, i) => insert.run(u.id, `campaign-update-2026-11-09:${i < today ? "today" : "tomorrow"}:${u.id}`, u.email, subject, message, i < today ? now : tomorrow, now));
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'november_campaign_update_email',?,?)")
          .run(admin.id, JSON.stringify({ total: recipients.length, today, tomorrow: recipients.length - today, tomorrow_at: tomorrow }), now);
      })();
      return c.json({ queued: recipients.length, today, tomorrow: recipients.length - today, tomorrow_at: tomorrow });
    }),
  );
  app.post(
    "/api/work/admin/november-invitation",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const recipients = (db.prepare(`SELECT u.id,u.email FROM users u
        WHERE u.role='influencer' AND u.suspended_at=0 AND (u.username IS NULL OR u.email!=u.username)
          AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))
        ORDER BY u.id`).all() as { id: number; email: string }[])
        .filter(u => /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(u.email));
      const existing = db.prepare("SELECT COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE 'november-2026-invitation:%'").get() as { count: number };
      const split = Math.ceil(recipients.length / 2);
      if (b.dry_run !== false) return c.json({ count: recipients.length, today: split, tomorrow: recipients.length - split, existing: existing.count });
      const expected = integer(b.expected_count, "발송 대상 인원", 1, 2000);
      if (expected !== recipients.length || existing.count) fail("발송 대상이 변경되었거나 이미 예약되었습니다.", 409);
      const now = Date.now();
      const kstDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
      if (kstDate !== "2026-11-04") fail("오늘 발송 예약 가능 시간이 지났습니다.", 409);
      const tomorrow = Date.parse("2026-11-05T17:00:00+09:00");
      const subject = "[Seoul Scent] 11월 캠페인 참여 안내 / November Campaigns Are Open";
      const message = `English\n\nHello Global Ambassadors,\nThis is Eunchong Kim from Seoul Scent.\n\nNew campaigns are open. Please explore the opportunities and apply to the ones that interest you:\nhttps://seoul-scent.onrender.com/campaigns\n\nIf you are selected, please join our KakaoTalk Open Chat to confirm your participation and receive campaign updates.\nOpen Chat: https://open.kakao.com/o/gKM5lLKi\nEntry code: 1101\n\nAccounts with no campaign applications by November 30 will be subject to future application restrictions. We also plan to make future paid collaboration campaigns available to Silver-tier members and above.\n\nWe look forward to working with you.\nEunchong Kim\nSeoul Scent\n\n--------------------\n\n한국어\n\n글로벌 앰버서더 여러분, 안녕하세요. Seoul Scent 운영자 김은총입니다.\n\n현재 다양한 캠페인의 참여자를 모집하고 있습니다. 관심 있는 캠페인을 확인하고 지원해 주세요.\nhttps://seoul-scent.onrender.com/campaigns\n\n선정되신 분은 활동 참여 확정과 캠페인 안내를 위해 카카오톡 오픈채팅방에 입장해 주세요.\n오픈채팅방: https://open.kakao.com/o/gKM5lLKi\n참여 코드: 1101\n\n11월 30일까지 캠페인 신청 이력이 없는 계정은 향후 지원이 제한될 예정입니다. 또한 앞으로 진행할 유료 협업 캠페인은 실버 등급 이상부터 참여할 수 있도록 운영할 예정입니다.\n\n많은 참여 부탁드립니다.\n김은총 드림\nSeoul Scent`;
      db.transaction(() => {
        const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`);
        recipients.forEach((u, i) => insert.run(u.id, `november-2026-invitation:${u.id}`, u.email, subject, message, i < split ? now : tomorrow, now));
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'november_influencer_invitation',?,?)")
          .run(admin.id, JSON.stringify({ total: recipients.length, today: split, tomorrow: recipients.length - split, tomorrow_at: tomorrow }), now);
      })();
      return c.json({ queued: recipients.length, today: split, tomorrow: recipients.length - split, tomorrow_at: tomorrow });
    }),
  );
  app.post(
    "/api/work/admin/new-campaigns-december-email",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 발송할 수 있습니다.", 403);
      const config = emailConfig();
      if (!config.configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const now = Date.now();
      const schedule = [
        Date.parse("2026-12-09T10:00:00+09:00"),
        Date.parse("2026-12-10T12:00:00+09:00"),
      ];
      const labels: Record<number, string> = {
        65: "LOROHA Araato Raw Seaweed Oily Scalp Shampoo — 10-Day Scalp Reset",
        64: "LUREN Renew Active — All-in-One Reels Campaign (1+1 Offer)",
        63: "ARIRAQUE Wrinkle Mugwort Cream",
        58: "Another Fruits — Four Premium Tropical Dried Fruits",
        56: "SINSURU Watery Sulfur Pore Cleansing Powder",
        55: "DR.LIGHT Illite Hair Shampoo",
        54: "ONE SEED Sparassis Crispa Ceramide Cream",
        53: "ONE SEED Sparassis Crispa Intensive Soothing Toner",
        52: "ONE SEED Sparassis Crispa Serum",
        51: "LeeYun Repair Lotion — Barrier Care for Dry, Itchy Skin",
      };
      const campaigns = db.prepare(`SELECT id,recruit_date FROM campaigns
        WHERE deleted_at=0 AND is_draft=0 AND status='recruiting' AND recruit_start<=? AND recruit_due>?
        ORDER BY id DESC`).all(now, now) as { id: number; recruit_date: string }[];
      if (!campaigns.length || campaigns.some((campaign) => !labels[campaign.id]))
        fail("영문 안내가 준비되지 않은 모집 중 캠페인이 있습니다.", 409);
      const recipients = (db.prepare(`SELECT u.id,u.email FROM users u
        WHERE u.role='influencer' AND u.suspended_at=0 AND (u.username IS NULL OR u.email!=u.username)
          AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))
        ORDER BY u.id`).all() as { id: number; email: string }[])
        .filter((u) => /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(u.email));
      const batches = [Math.ceil(recipients.length / 2), Math.floor(recipients.length / 2)];
      if (!recipients.length || batches[0] > config.dailyLimit)
        fail("발송 대상이 없거나 하루 메일 발송 한도를 초과합니다.", 409);
      const eventPrefix = "new-campaigns-2026-12:";
      const existing = (db.prepare("SELECT COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE ?")
        .get(`${eventPrefix}%`) as { count: number }).count;
      const subject = "💜 New Creator Campaigns Are Open | LUREN, ARIRAQUE & More";
      const item = (campaign: { id: number; recruit_date: string }) =>
        `• ${labels[campaign.id]} — Apply by ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${campaign.recruit_date}T00:00:00Z`))}`;
      const featured = campaigns.filter((campaign) => [64, 63].includes(campaign.id));
      const others = campaigns.filter((campaign) => ![64, 63].includes(campaign.id));
      const message = `Hi creators,\n\n💜 NEW + NOW OPEN\n\nFresh projects have landed on Seoul Scent. Find a product you would love to share with your audience:\n\n${featured.map(item).join("\n")}${others.length ? `\n\nALSO RECRUITING\n\n${others.map(item).join("\n")}` : ""}\n\nCheck each campaign's eligibility, content requirements and deadline before you apply. Some deadlines are coming up soon, so take a look today.\n\nExplore all campaigns\n${config.origin}/campaigns\n\nWe can't wait to see what you create!\nThe Seoul Scent Team`;
      if (b.dry_run !== false)
        return c.json({ count: recipients.length, batches, schedule, campaigns: campaigns.map((row) => row.id), existing, subject, body: message, hero_url: "https://raw.githubusercontent.com/hosannagod/ygsc-beauty/97be428f2c8cb43a0d69cbe91200e71519740dd3/seoul-scent/public/assets/seoul-scent-new-campaigns-dec-2026.jpg" });
      if (now >= schedule[0] || integer(b.expected_count, "발송 대상 인원", 1, 2000) !== recipients.length || existing ||
          !Array.isArray(b.expected_campaign_ids) ||
          JSON.stringify(b.expected_campaign_ids) !== JSON.stringify(campaigns.map((row) => row.id)))
        fail("발송 시간 또는 대상 캠페인이 변경되었습니다. 미리보기를 다시 확인해 주세요.", 409);
      db.transaction(() => {
        const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`);
        recipients.forEach((recipient, index) => insert.run(recipient.id, `${eventPrefix}${recipient.id}`, recipient.email, subject, message, schedule[index < batches[0] ? 0 : 1], now));
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'new_campaigns_december_email',?,?)")
          .run(admin.id, JSON.stringify({ total: recipients.length, batches, schedule, campaign_ids: campaigns.map((row) => row.id) }), now);
      })();
      return c.json({ queued: recipients.length, batches, schedule, campaign_ids: campaigns.map((row) => row.id) });
    }),
  );
  app.post(
    "/api/work/admin/new-campaigns-three-day-email",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 발송할 수 있습니다.", 403);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const recipients = (db.prepare(`SELECT u.id,u.email FROM users u
        WHERE u.role='influencer' AND u.suspended_at=0 AND (u.username IS NULL OR u.email!=u.username)
          AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))
        ORDER BY u.id`).all() as { id: number; email: string }[])
        .filter(u => /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(u.email));
      const eventPrefix = "new-campaigns-2026-11-18:";
      const existing = (db.prepare("SELECT COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE ?")
        .get(`${eventPrefix}%`) as { count: number }).count;
      const base = Math.floor(recipients.length / 3), extra = recipients.length % 3;
      const batches = [0, 1, 2].map(i => base + (i < extra ? 1 : 0));
      const schedule = [
        Date.parse("2026-11-18T19:00:00+09:00"),
        Date.parse("2026-11-19T19:00:00+09:00"),
        Date.parse("2026-11-20T19:00:00+09:00"),
      ];
      const subject = "[Seoul Scent] 새 캠페인 오픈! 지금 지원하세요 💜 / New campaigns are open";
      const message = `글로벌 앰버서더 여러분, 안녕하세요. 서울센트 운영자 김은총입니다.

새로운 캠페인이 열렸습니다. 관심 있는 캠페인의 조건과 일정을 확인하고 지원해 주세요.
캠페인 보기: https://seoul-scent.onrender.com/campaigns

[참여 전 확인]
1. 가입/로그인 후 프로필과 배송지를 정확히 입력해 주세요. 계정과 브론즈 등급이 확인되면 캠페인에 지원할 수 있습니다.
   사이트: https://seoul-scent.onrender.com/
2. 카카오톡 오픈채팅방에 입장해 주세요. 참여 코드: 1101
   https://open.kakao.com/o/gKM5lLKi
   채팅 프로필 이름은 신청 시 사용한 이름과 동일하게 설정해 주세요.

참여가 어렵다면 이 메일에 "참여 불가"라고 회신해 주세요.
서울센트 팀 드림

--------------------

Hi creators, this is Eunchong Kim from Seoul Scent.

New campaigns are open! Check the requirements and deadlines, then apply to those that fit your channel.
Explore campaigns: https://seoul-scent.onrender.com/campaigns

[Required Actions]
1. Sign up or log in and check that your profile and shipping address are accurate. You can apply once your account and Bronze tier are verified.
   Website: https://seoul-scent.onrender.com/
2. Join our KakaoTalk Open Chat. Passcode: 1101
   https://open.kakao.com/o/gKM5lLKi
   Use the exact name from your application as your chat profile name.

If you cannot participate, reply "Unable to participate" to this email.
The Seoul Scent Team`;
      if (b.dry_run !== false)
        return c.json({ count: recipients.length, batches, schedule, existing, subject, body: message });
      const expected = integer(b.expected_count, "발송 대상 인원", 1, 2000);
      if (expected !== recipients.length || existing)
        fail("발송 대상이 변경되었거나 이미 예약되었습니다.", 409);
      const now = Date.now();
      const kstDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
      if (kstDate !== "2026-11-18" || now >= schedule[0])
        fail("첫 발송 예약 시간이 지났습니다.", 409);
      db.transaction(() => {
        const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`);
        recipients.forEach((u, i) => {
          const batch = i < batches[0] ? 0 : i < batches[0] + batches[1] ? 1 : 2;
          insert.run(u.id, `${eventPrefix}${u.id}`, u.email, subject, message, schedule[batch], now);
        });
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'new_campaigns_three_day_email',?,?)")
          .run(admin.id, JSON.stringify({ total: recipients.length, batches, schedule }), now);
      })();
      return c.json({ queued: recipients.length, batches, schedule });
    }),
  );
  app.post(
    "/api/work/admin/overdue-final-upload-email",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 발송할 수 있습니다.", 403);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      const recipients = overdueFinalRows(db);
      const byUser = new Map<number, typeof recipients>();
      for (const a of recipients) byUser.set(a.influencer_id, [...(byUser.get(a.influencer_id) || []), a]);
      const campaigns = [...recipients.reduce((groups, a) => {
        const group = groups.get(a.campaign_id) || { id: a.campaign_id, title: a.title, final_date: a.final_date, count: 0 };
        group.count++;
        groups.set(a.campaign_id, group);
        return groups;
      }, new Map<number, { id: number; title: string; final_date: string; count: number }>()).values()];
      const existing = (db.prepare("SELECT COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE ?")
        .get(`${overdueFinalPrefix}%`) as { count: number }).count;
      if (b.dry_run !== false)
        return c.json({ applications: recipients.length, recipients: byUser.size, campaigns, scheduled_at: overdueFinalAt, existing,
          sample_subject: byUser.size ? overdueFinalSubject : "",
          sample_body: byUser.size ? overdueFinalBody(byUser.values().next().value!) : "" });
      const expected = integer(b.expected_count, "발송 대상 인원", 1, 2000),
        expectedApplications = integer(b.expected_applications, "미제출 신청 건수", 1, 2000);
      if (expected !== byUser.size || expectedApplications !== recipients.length || existing)
        fail("발송 대상이 변경되었거나 이미 예약되었습니다.", 409);
      if (Date.now() >= overdueFinalAt) fail("예약 시간이 지났습니다.", 409);
      const now = Date.now();
      db.transaction(() => {
        const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`);
        for (const [userId, rows] of byUser)
          insert.run(userId, `${overdueFinalPrefix}${userId}`, rows[0].email,
            overdueFinalSubject, overdueFinalBody(rows), overdueFinalAt, now);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'overdue_final_upload_email',?,?)")
          .run(admin.id, JSON.stringify({ recipients: byUser.size, applications: recipients.length, campaigns, scheduled_at: overdueFinalAt }), now);
      })();
      return c.json({ queued: byUser.size, applications: recipients.length, campaigns, scheduled_at: overdueFinalAt });
    }),
  );
  app.post(
    "/api/work/admin/overdue-final-upload-email/refresh",
    wrap(async (c) => {
      const admin = role(c, "admin"), b = await body(c);
      if (admin.id !== 1 || admin.email.toLowerCase() !== "hosannagod@gmail.com")
        fail("운영자 계정만 수정할 수 있습니다.", 403);
      if (Date.now() >= overdueFinalAt) fail("예약 시간이 지났습니다.", 409);
      const pending = db.prepare("SELECT id,user_id FROM broadcast_email_outbox WHERE event_key LIKE ? AND status='pending' ORDER BY id")
        .all(`${overdueFinalPrefix}%`) as { id: number; user_id: number }[];
      const expected = integer(b.expected_pending, "기존 예약 건수", 1, 2000);
      if (pending.length !== expected) fail("예약 건수가 변경되었습니다.", 409);
      let active = 0, canceled = 0;
      db.transaction(() => {
        const update = db.prepare("UPDATE broadcast_email_outbox SET body=? WHERE id=? AND status='pending'");
        const cancel = db.prepare("UPDATE broadcast_email_outbox SET status='failed',last_error='campaign_excluded' WHERE id=? AND status='pending'");
        for (const item of pending) {
          const remaining = overdueFinalRows(db, item.user_id);
          if (remaining.length) {
            active += update.run(overdueFinalBody(remaining), item.id).changes;
          } else {
            canceled += cancel.run(item.id).changes;
          }
        }
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'overdue_final_upload_email_refresh',?,?)")
          .run(admin.id, JSON.stringify({ pending_before: pending.length, active, canceled, excluded_campaign_id: 5 }), Date.now());
      })();
      return c.json({ pending_before: pending.length, active, canceled, remaining_applications: overdueFinalRows(db).length });
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/guide-email",
    wrap(async (c) => {
      const u = role(c, "admin"),
        campaign = campaignFor(db, id(c), u, true),
        b = await body(c);
      if (!emailConfig().configured)
        fail("메일 발송 설정을 확인해 주세요.", 503);
      const message = text(b.message, "콘텐츠 가이드 메일", 20, 12000),
        expected = integer(b.expected_count, "발송 대상 인원", 1, 500);
      const result = db.transaction(() => {
        const recipients = db
          .prepare(
            `SELECT a.id,u.email FROM applications a JOIN users u ON u.id=a.influencer_id
           WHERE a.campaign_id=? AND a.status='shipping' AND a.tracking_number!=''
             AND u.suspended_at=0 AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))
           ORDER BY a.id`,
          )
          .all(campaign.id) as { id: number; email: string }[];
        if (recipients.length !== expected)
          fail(
            "배송 대상 인원이 변경됐습니다. 명단을 다시 확인해 주세요.",
            409,
          );
        const now = Date.now();
        const insert = db.prepare(
          `INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
           VALUES(?,?,?,?,?,?,?)`,
        );
        let queued = 0;
        for (const recipient of recipients)
          queued += insert.run(
            recipient.id,
            `content-guide:${campaign.id}:${recipient.id}`,
            recipient.email,
            `[Seoul Scent] ${campaign.title} Content guide / 콘텐츠 가이드`,
            `${message}\n\n`,
            now,
            now,
          ).changes;
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,?,?,?)",
        ).run(
          u.id,
          "campaign_guide_email",
          `campaign:${campaign.id};queued:${queued}`,
          now,
        );
        return { recipients: recipients.length, queued };
      })();
      return c.json(result);
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/final-reminder-email",
    wrap(async (c) => {
      const u = role(c, "admin"),
        campaign = campaignFor(db, id(c), u, true),
        b = await body(c);
      if (!emailConfig().configured)
        fail("메일 발송 설정을 확인해 주세요.", 503);
      const finalDate = text(b.final_date, "최종 업로드 마감일", 10, 10),
        expected = integer(b.expected_count, "발송 대상 인원", 1, 500),
        reminderRound = integer(b.reminder_round ?? 1, "재안내 회차", 1, 10);
      if (campaign.final_date !== finalDate || campaign.final_due <= Date.now())
        fail("캠페인의 최종 업로드 마감일을 다시 확인해 주세요.", 409);
      const recipients = db.prepare(
        `SELECT a.id,u.email,u.name FROM applications a
         JOIN users u ON u.id=a.influencer_id
         WHERE a.campaign_id=? AND a.status='shipping'
           AND a.tracking_number!='' AND a.final_url=''
           AND u.suspended_at=0 AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))
         ORDER BY a.id`,
      ).all(campaign.id) as { id: number; email: string; name: string }[];
      if (recipients.length !== expected)
        fail(`발송 대상이 변경됐습니다. 현재 ${recipients.length}명입니다.`, 409);
      if (b.dry_run !== false)
        return c.json({ recipients: recipients.length, queued: 0, applied: false });
      const now = Date.now(),
        dueEn = new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric",
        }).format(new Date(campaign.final_due - 1)),
        dueKo = new Intl.DateTimeFormat("ko-KR", {
          timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric",
        }).format(new Date(campaign.final_due - 1)),
        todayKst = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
        }).format(now),
        dueToday = finalDate === todayKst;
      const queued = db.transaction(() => {
        const insert = db.prepare(
          `INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
           VALUES(?,?,?,?,?,?,?)`,
        );
        let count = 0;
        for (const recipient of recipients) {
          const message = `English

Hello ${recipient.name},

This is a reminder for the ${campaign.title_en || campaign.title} campaign. Please publish your content and submit the final post link ${dueToday ? `by 11:59 PM today, ${dueEn} (KST)` : `by ${dueEn} (KST)`}.

If you have not received the product, please reply to this email so we can check the delivery.

--------------------

한국어

안녕하세요, ${recipient.name}님.

${campaign.title} 캠페인의 콘텐츠를 게시한 뒤 최종 게시물 링크를 ${dueToday ? `오늘(${dueKo}) 23:59(한국시간)` : dueKo}까지 제출해 주세요.

제품을 아직 받지 못하셨다면 이 메일에 회신해 주시면 배송 상태를 확인하겠습니다.

`;
          count += insert.run(
            recipient.id,
            `final-reminder:${campaign.id}:${recipient.id}:${finalDate}${reminderRound > 1 ? `:round-${reminderRound}` : ""}`,
            recipient.email,
            dueToday ? `[Seoul Scent] ${campaign.title} Due today / 오늘 업로드 마감` : `[Seoul Scent] ${campaign.title} Final upload reminder / 최종 업로드 안내`,
            message,
            now,
            now,
          ).changes;
        }
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_final_reminder_email',?,?)",
        ).run(u.id, JSON.stringify({ campaign_id: campaign.id, final_date: finalDate, reminder_round: reminderRound, recipients: recipients.length, queued: count }), now);
        return count;
      })();
      return c.json({ recipients: recipients.length, queued, applied: true });
    }),
  );
  app.post(
    "/api/work/admin/campaigns/:id/progress-email",
    wrap(async (c) => {
      const admin = role(c, "admin"), campaign = campaignFor(db, id(c), admin, true), b = await body(c);
      if (!emailConfig().configured) fail("메일 발송 설정을 확인해 주세요.", 503);
      if (!["shipping", "selected"].includes(b.audience)) fail("발송 대상을 확인해 주세요.");
      const expected = integer(b.expected_count, "발송 대상 인원", 1, 500);
      const date = text(b.final_date, "최종 업로드 마감일", 10, 10);
      if (campaign.final_date !== date) fail("마감일이 변경됐습니다. 다시 확인해 주세요.", 409);
      const recipients = db.prepare(`SELECT a.id,u.email,u.name FROM applications a JOIN users u ON u.id=a.influencer_id
        WHERE a.campaign_id=? AND a.status=? AND a.final_url='' AND (?='selected' OR a.tracking_number!='')
          AND u.suspended_at=0 AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email)) ORDER BY a.id`)
        .all(campaign.id, b.audience, b.audience) as { id: number; email: string; name: string }[];
      if (recipients.length !== expected) fail(`발송 대상이 변경됐습니다. 현재 ${recipients.length}명입니다.`, 409);
      if (b.dry_run !== false) return c.json({ recipients: recipients.length, queued: 0, applied: false });
      const shipping = b.audience === "shipping", now = Date.now();
      const queued = db.transaction(() => {
        const insert = db.prepare(`INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
          VALUES(?,?,?,?,?,?,?)`);
        let count = 0;
        for (const recipient of recipients) {
          const message = `한국어

${recipient.name}님, 안녕하세요. Seoul Scent입니다.

${campaign.title} 캠페인 진행 상황을 안내드립니다.
${shipping ? "제품 배송정보가 등록되었습니다. 제품을 잘 받으셨는지 확인해 주세요. 아직 받지 못하셨다면 이 메일에 회신해 주세요." : "제품 배송을 준비 중입니다. 내 캠페인에서 참여 의사와 배송지를 확인해 주세요. 배송이 시작되면 콘텐츠를 제작해 주세요."}
콘텐츠를 게시한 뒤 최종 SNS 링크를 ${date}까지 내 캠페인에 제출해 주세요. 이미 제출하셨다면 추가 제출은 필요하지 않습니다.

내 캠페인: https://seoul-scent.onrender.com/applications

--------------------

English

Hello ${recipient.name},

Here is an update on your ${campaign.title} campaign.
${shipping ? "Your shipping information has been registered. Please check that you received the product. If you have not received it, reply to this email." : "We are preparing shipment. Please confirm your participation and shipping address in My Campaigns. Create your content after the product arrives."}
Please publish your content and submit the final social post link in My Campaigns by ${date} (KST).

My Campaigns: https://seoul-scent.onrender.com/applications
`;
          count += insert.run(recipient.id, `progress:2026-10-27:${campaign.id}:${b.audience}:${recipient.id}`,
            recipient.email, `[Seoul Scent] ${campaign.title} 진행 상황 / Campaign update`, message, now, now).changes;
        }
        return count;
      })();
      return c.json({ recipients: recipients.length, queued, applied: true });
    }),
  );
  app.get(
    "/api/work/admin/campaigns/:id/guide-email",
    wrap((c) => {
      const u = role(c, "admin"),
        campaign = campaignFor(db, id(c), u, true);
      return c.json({
        campaign_id: campaign.id,
        counts: db
          .prepare(
            "SELECT status,COUNT(*) AS count FROM email_outbox WHERE event_key LIKE ? GROUP BY status",
          )
          .all(`content-guide:${campaign.id}:%`),
      });
    }),
  );
  app.post(
    "/api/work/admin/email/:id/retry",
    wrap((c) => {
      const u = role(c, "admin");
      db.transaction(() => {
        const result = db
          .prepare(
            "UPDATE email_outbox SET status='pending',attempts=0,next_attempt=?,last_error='' WHERE id=? AND status='failed' AND event_key NOT LIKE 'brand_shipping_ready:%' AND lower(recipient) NOT IN (SELECT email FROM blocked_emails) AND application_id IN (SELECT a.id FROM applications a JOIN campaigns c ON c.id=a.campaign_id WHERE c.deleted_at=0)",
          )
          .run(Date.now(), id(c));
        if (!result.changes) fail("실패한 메일만 재시도할 수 있습니다.", 409);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,?,?,?)",
        ).run(u.id, "email_retry", `email:${id(c)}`, Date.now());
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/notifications",
    wrap((c) => {
      const u = current(c);
      return c.json({
        notifications: db
          .prepare(
            "SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100",
          )
          .all(u.id),
        unread: (
          db
            .prepare(
              "SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL",
            )
            .get(u.id) as any
        ).n,
      });
    }),
  );
  app.post(
    "/api/work/notifications/read",
    wrap((c) => {
      const u = current(c);
      db.prepare(
        "UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",
      ).run(Date.now(), u.id);
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/admin/settings",
    wrap((c) => {
      role(c, "admin");
      return c.json({
        settings: db
          .prepare("SELECT * FROM workflow_settings WHERE id=1")
          .get(),
      });
    }),
  );
  app.put(
    "/api/work/admin/settings",
    wrap(async (c) => {
      const admin = role(c, "admin");
      const b = await body(c);
      b.tier2_views = 0;
      b.tier3_views = 0;
      b.tier4_views = 0;
      const keys = [
        "penalty_days",
        "demotion",
        "blacklist_after",
        "tier2_count",
        "tier3_count",
        "tier4_count",
        "tier2_views",
        "tier3_views",
        "tier4_views",
      ];
      const values = keys.map((k) =>
        integer(
          b[k],
          k,
          k.includes("views") ? 0 : 1,
          k === "penalty_days"
            ? 365
            : k === "demotion"
              ? 2
              : k === "blacklist_after"
                ? 10
                : 1_000_000_000,
        ),
      );
      if (
        b.tier2_count > b.tier3_count ||
        b.tier3_count > b.tier4_count ||
        b.tier2_views > b.tier3_views ||
        b.tier3_views > b.tier4_views
      )
        fail("등급 기준은 단계가 높아질수록 같거나 증가해야 합니다.");
      db.transaction(() => {
        db.prepare(
          `UPDATE workflow_settings SET ${keys.map((k) => k + "=?").join(",")} WHERE id=1`,
        ).run(...values);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,?,?,?)",
        ).run(
          admin.id,
          "settings",
          JSON.stringify(
            Object.fromEntries(keys.map((key, index) => [key, values[index]])),
          ),
          Date.now(),
        );
        const users = db
          .prepare("SELECT user_id FROM influencer_profiles")
          .all() as any[];
        for (const p of users) recalculateTier(db, p.user_id);
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/admin/users",
    wrap((c) => {
      role(c, "admin");
      return c.json({
        users: db
          .prepare(
            `SELECT u.id,u.name,CASE WHEN u.email=u.username THEN '' ELSE u.email END AS email,u.username,u.phone,u.must_change_password,u.suspended_at,u.role,u.created_at,p.social_url,p.nationality,p.import_review_required,p.followers,p.tier,p.completed_count,p.onboarding_approved,p.campaign_access_granted,p.total_views,p.no_show_count,p.blocked_until,p.blacklisted,(SELECT COUNT(*) FROM applications WHERE influencer_id=u.id) AS application_count,(SELECT COUNT(*) FROM applications ongoing JOIN campaigns active_campaign ON active_campaign.id=ongoing.campaign_id WHERE active_campaign.deleted_at=0 AND ongoing.influencer_id=u.id AND ongoing.status NOT IN ('applied','rejected','completed','no_show')) AS active_count FROM users u LEFT JOIN influencer_profiles p ON p.user_id=u.id ORDER BY u.id DESC`,
          )
          .all()
          .map((u: any) => ({
            ...u,
            can_apply:
              u.role === "influencer" &&
              !u.suspended_at &&
              !u.must_change_password &&
              profileComplete(u) &&
              campaignEligible(u) &&
              !u.blacklisted &&
              u.blocked_until <= Date.now(),
          })),
      });
    }),
  );
  app.post(
    "/api/work/admin/influencers/grant-import-access",
    wrap(async (c) => {
      const admin = role(c, "admin"),
        b = await body(c);
      const expected = integer(b.expected_count, "대상 인원", 1, 500);
      const candidates = db
        .prepare(
          `SELECT u.id,u.password_hash,u.must_change_password,p.*
           FROM users u JOIN influencer_profiles p ON p.user_id=u.id
           WHERE u.role='influencer' AND u.must_change_password=1
             AND p.completed_count=0 AND p.onboarding_approved=0
             AND p.campaign_access_granted=0 AND p.blacklisted=0
             AND p.blocked_until<=?`,
        )
        .all(Date.now()) as any[];
      const ids = candidates
        .filter((person) =>
          profileComplete(person) && verifyPassword("0000", person.password_hash),
        )
        .map((person) => person.id);
      if (ids.length !== expected)
        fail(`대상 인원이 변경되었습니다. 현재 ${ids.length}명입니다.`, 409);
      if (b.dry_run !== false) return c.json({ count: ids.length, applied: false });
      db.transaction(() => {
        const grant = db.prepare(
          "UPDATE influencer_profiles SET campaign_access_granted=1 WHERE user_id=? AND campaign_access_granted=0",
        );
        for (const userId of ids) grant.run(userId);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'campaign_access_grant',?,?)",
        ).run(admin.id, JSON.stringify({ user_ids: ids, count: ids.length }), Date.now());
      })();
      return c.json({ count: ids.length, applied: true });
    }),
  );
  app.post(
    "/api/work/admin/users/:id/grant-bronze-access",
    wrap((c) => {
      const actor = role(c, "admin"), target = id(c);
      const result = db.transaction(() => {
        const user = db.prepare("SELECT id,role FROM users WHERE id=?").get(target) as any;
        const profile = db.prepare("SELECT * FROM influencer_profiles WHERE user_id=?").get(target) as any;
        if (!user || user.role !== "influencer" || !profile)
          fail("인플루언서를 찾을 수 없습니다.", 404);
        if (!profileComplete(profile)) fail("프로필 정보를 먼저 완료해 주세요.", 409);
        if (profile.blacklisted || profile.blocked_until > Date.now())
          fail("지원 제한 중인 계정입니다.", 409);
        db.prepare("UPDATE influencer_profiles SET onboarding_approved=1 WHERE user_id=?").run(target);
        db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
          .run(actor.id, target, "grant_bronze_access", "Admin approved bronze campaign access", Date.now());
        notify(db, target, "브론즈 등급으로 승급되었습니다. 캠페인에 지원할 수 있습니다.", "/campaigns");
        return { success: true, user_id: target };
      })();
      return c.json(result);
    }),
  );
  app.post(
    "/api/work/admin/users",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        b = await body(c);
      const email = text(b.email, "이메일", 3, 254).toLowerCase();
      const name = text(b.name, "이름", 2, 60);
      if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email))
        fail("올바른 이메일 주소를 입력해 주세요.");
      if (db.prepare("SELECT id FROM users WHERE lower(email)=?").get(email))
        fail("이미 사용 중인 이메일입니다.", 409);
      const temporaryPassword = randomBytes(24).toString("base64url");
      const userId = db.transaction(() => {
        const result = db
          .prepare(
            "INSERT INTO users(email,name,role,password_hash,must_change_password) VALUES(?,?,'admin',?,1)",
          )
          .run(email, name, hashPassword(temporaryPassword));
        const id = Number(result.lastInsertRowid);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(
          actor.id,
          id,
          "admin_account_create",
          JSON.stringify({ email, must_change_password: true }),
          Date.now(),
        );
        return id;
      })();
      c.header("Cache-Control", "no-store");
      return c.json(
        {
          id: userId,
          email,
          name,
          role: "admin",
          must_change_password: true,
          temporary_password: temporaryPassword,
        },
        201,
      );
    }),
  );
  app.post(
    "/api/work/admin/selection-preview",
    wrap((c) => {
      const actor = role(c, "admin");
      const email = "preview.influencer@example.invalid";
      if (db.prepare("SELECT id FROM users WHERE email=?").get(email))
        fail("체험 계정이 이미 있습니다. 기존 계정을 확인해 주세요.", 409);
      if (
        db
          .prepare("SELECT id FROM users WHERE email=? OR username=?")
          .get("influtest", "influtest")
      )
        fail("체험용 아이디가 이미 사용 중입니다.", 409);
      const password = randomBytes(18).toString("base64url");
      const formatDate = (offset: number) =>
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Seoul",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(Date.now() + offset * 86400_000));
      const recruitDate = formatDate(7);
      const draftDate = formatDate(30);
      const finalDate = formatDate(60);
      const created = db.transaction(() => {
        const userId = Number(
          db
            .prepare(
              "INSERT INTO users(email,name,role,password_hash,username) VALUES(?,?,'influencer',?,'influtest')",
            )
            .run(email, "선정 화면 체험용", hashPassword(password))
            .lastInsertRowid,
        );
        db.prepare(
          "UPDATE influencer_profiles SET recipient_name=?,shipping_phone=?,postal_code=?,address=? WHERE user_id=?",
        ).run(
          "체험용 수령인",
          "01000000000",
          "00000",
          "서울특별시 예시구 향기로 10",
          userId,
        );
        const campaignId = Number(
          db
            .prepare(
              `INSERT INTO campaigns(brand_id,title,product,description,guidelines,capacity,pay_type,recruit_date,draft_date,final_date,recruit_due,draft_due,final_due,status,is_draft,import_key,review_required)
             VALUES(?,?,?,?,?,1,'gifted',?,?,?,?,?,?,'closed',1,?,1)`,
            )
            .run(
              actor.id,
              "[체험용] 선정 확인 화면",
              "화면 체험용 제품 (실물 발송 없음)",
              "인플루언서 선정 후 참여 확인 화면을 살펴보는 비공개 캠페인입니다. 실제 협찬이나 발송은 진행하지 않습니다.",
              "화면 체험용입니다. 실제 주소나 개인정보를 입력하지 말고 예시 배송지와 확인 항목을 살펴보세요.",
              recruitDate,
              draftDate,
              finalDate,
              deadline(recruitDate),
              deadline(draftDate),
              deadline(finalDate),
              "admin-selection-preview:v1",
            ).lastInsertRowid,
        );
        const applicationId = Number(
          db
            .prepare(
              `INSERT INTO applications(campaign_id,influencer_id,status,consent_at,consent_version,phone,address,secondary_use_consent,original_delivery_consent)
             VALUES(?,?,'selected',?,'secondary-use-v2',?,'',1,1)`,
            )
            .run(campaignId, userId, Date.now(), "01000000000").lastInsertRowid,
        );
        event(
          db,
          { id: applicationId },
          actor.id,
          "selected",
          "체험용 계정의 선정 화면입니다. 실제 배송이나 콘텐츠 제출은 진행하지 않습니다.",
        );
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(
          actor.id,
          userId,
          "selection_preview_create",
          JSON.stringify({
            campaign_id: campaignId,
            application_id: applicationId,
          }),
          Date.now(),
        );
        return { userId, campaignId, applicationId };
      })();
      c.header("Cache-Control", "no-store");
      return c.json(
        {
          email,
          password,
          application_id: created.applicationId,
          campaign_id: created.campaignId,
        },
        201,
      );
    }),
  );
  app.put(
    "/api/work/admin/selection-preview/username",
    wrap((c) => {
      const actor = role(c, "admin");
      const user = db
        .prepare(
          `SELECT u.id,u.username FROM users u
         JOIN applications a ON a.influencer_id=u.id
         JOIN campaigns c ON c.id=a.campaign_id
         WHERE u.email='preview.influencer@example.invalid'
           AND u.role='influencer' AND c.import_key='admin-selection-preview:v1'`,
        )
        .get() as { id: number; username: string | null } | undefined;
      if (!user) return fail("체험 계정을 찾을 수 없습니다.", 404);
      if (user.username === "influtest")
        return c.json({ username: "influtest" });
      if (
        db
          .prepare(
            "SELECT id FROM users WHERE (email=? OR username=?) AND id!=?",
          )
          .get("influtest", "influtest", user.id)
      )
        fail("체험용 아이디가 이미 사용 중입니다.", 409);
      db.transaction(() => {
        db.prepare("UPDATE users SET username='influtest' WHERE id=?").run(
          user.id,
        );
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
        db.prepare("DELETE FROM login_attempts WHERE email IN (?,?)").run(
          "influtest",
          `login:${user.id}`,
        );
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(
          actor.id,
          user.id,
          "selection_preview_username",
          "influtest",
          Date.now(),
        );
      })();
      return c.json({ username: "influtest" });
    }),
  );
  app.get(
    "/api/work/admin/influencers.xlsx",
    wrap(async (c) => {
      role(c, "admin");
      const rows = db
        .prepare(
          `SELECT u.id,u.name,u.email,u.suspended_at,p.phone,p.nationality,p.social_url,p.followers,p.tier,p.completed_count,p.onboarding_approved
         FROM users u JOIN influencer_profiles p ON p.user_id=u.id
         WHERE u.role='influencer' ORDER BY p.followers DESC,u.id ASC`,
        )
        .all() as any[];
      const book = new ExcelJS.Workbook();
      const summary = book.addWorksheet("요약");
      summary.addRows([
        ["항목", "결과"],
        [
          "생성 일시 (한국 시간)",
          new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }),
        ],
        ["전체 인플루언서", rows.length],
        ["팔로워 수 등록 인원", rows.filter((r) => r.followers > 0).length],
        ["팔로워 수 미등록 인원", rows.filter((r) => r.followers === 0).length],
        ["팔로워 합계", rows.reduce((sum, r) => sum + r.followers, 0)],
        [
          "집계 안내",
          "현재 저장된 수치입니다. 반올림된 표시값을 환산한 수치가 포함될 수 있으며, 계정 간 팔로워 중복을 제거한 고유 도달 인원이 아닙니다.",
        ],
      ]);
      const columns = [
        { header: "이름", key: "name", width: 28 },
        { header: "이메일", key: "email", width: 38 },
        { header: "국적", key: "nationality", width: 22 },
        { header: "연락처", key: "phone", width: 22 },
        { header: "SNS 링크", key: "social_url", width: 65 },
        { header: "팔로워 수", key: "followers", width: 18 },
        { header: "등급", key: "grade", width: 16 },
        { header: "완료 참여 횟수", key: "completed_count", width: 20 },
        { header: "확인 상태", key: "status", width: 25 },
      ];
      const output = rows.map((r) => ({
        ...r,
        email: r.suspended_at ? "" : r.email,
        grade: tierLabel(r.tier, r.completed_count, r.onboarding_approved),
        status:
          r.suspended_at
            ? "계정 정지·메일 제외"
            : r.followers > 0
            ? "수치 등록됨"
            : r.social_url
              ? "팔로워 수 확인 필요"
              : "SNS 미등록",
      }));
      for (const [name, data] of [
        ["전체 명단", output],
        ["팔로워 확인 필요", output.filter((r) => r.followers === 0)],
      ] as const) {
        const sheet = book.addWorksheet(name);
        sheet.columns = columns;
        sheet.addRows(data);
        sheet.views = [{ state: "frozen", ySplit: 1 }];
        sheet.autoFilter = { from: "A1", to: "I1" };
        sheet.getColumn("phone").numFmt = "@";
        sheet.getColumn("followers").numFmt = "#,##0";
      }
      summary.getColumn(1).width = 30;
      summary.getColumn(2).width = 90;
      summary.getColumn(2).alignment = { wrapText: true };
      for (const sheet of book.worksheets)
        sheet.getRow(1).font = { bold: true };
      return new Response((await book.xlsx.writeBuffer()) as any, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="seoul-scent-influencers-${seoulToday()}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }),
  );
  for (const extension of ["pdf", "pptx"] as const) {
    app.get(
      `/api/work/admin/brand-introduction.${extension}`,
      wrap(async (c) => {
        role(c, "admin");
        const filename = `seoul-scent-brand-introduction.${extension}`;
        const file = await readFile(`./documents/${filename}`);
        return new Response(file as any, {
          headers: {
            "Content-Type":
              extension === "pdf"
                ? "application/pdf"
                : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "Content-Disposition": `${extension === "pdf" && c.req.query("view") === "1" ? "inline" : "attachment"}; filename="${filename}"`,
            "Cache-Control": "no-store",
          },
        });
      }),
    );
  }
  const contentReportPath = () => {
    if (db.name === ":memory:")
      fail("보고서 저장에는 영구 저장소가 필요합니다.", 409);
    return join(dirname(db.name), "admin-reports", "content-followers.xlsx");
  };
  app.put(
    "/api/work/admin/reports/content-followers",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        b = await body(c);
      if (
        typeof b.file !== "string" ||
        b.file.length > 2_800_000 ||
        !/^[A-Za-z0-9+/]+=*$/.test(b.file)
      )
        fail("2MB 이하 XLSX 보고서를 선택해 주세요.");
      const buffer = Buffer.from(b.file, "base64");
      validateWorkbookArchive(buffer);
      const book = new ExcelJS.Workbook();
      try {
        await book.xlsx.load(buffer as any);
      } catch {
        fail("엑셀 파일을 읽을 수 없습니다.");
      }
      if (
        !book.getWorksheet("개별 안내 명단") ||
        !book.getWorksheet("인원·팔로워 요약")
      )
        fail("개별 안내 명단과 인원·팔로워 요약 시트를 포함해 주세요.");
      const path = contentReportPath(),
        temporary = path + "." + randomUUID();
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      try {
        await writeFile(temporary, buffer, { flag: "wx", mode: 0o600 });
        await rename(temporary, path);
      } finally {
        await unlink(temporary).catch(() => {});
      }
      db.prepare(
        "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,?,?,?)",
      ).run(
        actor.id,
        "content_followers_report",
        JSON.stringify({ bytes: buffer.length }),
        Date.now(),
      );
      return c.json({
        success: true,
        url: "/api/work/admin/reports/content-followers.xlsx",
      });
    }),
  );
  app.get(
    "/api/work/admin/reports/content-followers.xlsx",
    wrap(async (c) => {
      role(c, "admin");
      let file: Buffer;
      try {
        file = await readFile(contentReportPath());
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          fail("보고서가 아직 등록되지 않았습니다.", 404);
        throw error;
      }
      return new Response(file as any, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="content-links-with-followers.xlsx"',
          "Cache-Control": "no-store",
        },
      });
    }),
  );
  app.post(
    "/api/work/admin/users/:id/suspend",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        target = id(c),
        b = await body(c);
      const user = db.prepare("SELECT id,email,role,suspended_at FROM users WHERE id=?")
        .get(target) as { id: number; email: string; role: string; suspended_at: number } | undefined;
      if (!user || user.role !== "influencer") return fail("인플루언서 계정을 찾을 수 없습니다.", 404);
      if (typeof b.confirm_email !== "string" || b.confirm_email.trim().toLowerCase() !== user.email.toLowerCase())
        fail("정지할 계정의 이메일을 확인해 주세요.", 409);
      const reason = text(b.reason, "계정 정지 사유", 5, 500);
      const result = db.transaction(() => {
        const now = Date.now();
        db.prepare("INSERT OR IGNORE INTO blocked_emails(email,created_at,actor_id) VALUES(?,?,?)")
          .run(user.email.toLowerCase(), now, actor.id);
        db.prepare("UPDATE users SET suspended_at=? WHERE id=? AND suspended_at=0").run(now, target);
        const sessions = db.prepare("DELETE FROM sessions WHERE user_id=?").run(target).changes;
        db.prepare("DELETE FROM password_reset_tokens WHERE user_id=?").run(target);
        const cancelled = db.prepare(`UPDATE email_outbox SET status='failed',last_error='recipient_suppressed'
          WHERE lower(recipient)=? AND status IN ('pending','sending')`)
          .run(user.email.toLowerCase()).changes;
        if (!user.suspended_at)
          db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)")
            .run(actor.id, target, "account_suspend", JSON.stringify({reason, sessions_revoked: sessions, emails_cancelled: cancelled}), now);
        return { success: true, already_suspended: !!user.suspended_at, sessions_revoked: sessions, emails_cancelled: cancelled };
      })();
      return c.json(result);
    }),
  );
  app.post(
    "/api/work/admin/users/:id/reset-password",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        target = id(c),
        b = await body(c);
      const user = db
        .prepare("SELECT id,email,username,role FROM users WHERE id=?")
        .get(target) as any;
      if (!user || !["influencer", "brand"].includes(user.role))
        fail("초기화할 계정을 찾을 수 없습니다.", 404);
      if (b.confirm_email !== user.email)
        fail("초기화할 계정의 이메일을 확인해 주세요.", 409);
      const temporary = text(b.temporary_password, "임시 비밀번호", 4, 128);
      const hash = hashPassword(temporary);
      const revoked = db.transaction(() => {
        db.prepare(
          "UPDATE users SET password_hash=?,must_change_password=1 WHERE id=?",
        ).run(hash, target);
        const sessions = db
          .prepare("DELETE FROM sessions WHERE user_id=?")
          .run(target).changes;
        for (const key of [
          user.email,
          user.username,
          `login:${target}`,
          `account:${target}`,
        ])
          if (key)
            db.prepare("DELETE FROM login_attempts WHERE email=?").run(key);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(
          actor.id,
          target,
          "password_reset",
          JSON.stringify({
            must_change_password: true,
            sessions_revoked: sessions,
          }),
          Date.now(),
        );
        return sessions;
      })();
      return c.json({
        success: true,
        must_change_password: true,
        sessions_revoked: revoked,
      });
    }),
  );
  app.get(
    "/api/work/admin/users/:id/login-status",
    wrap((c) => {
      role(c, "admin");
      const user = db
        .prepare(
          "SELECT id,email,username,role,must_change_password,password_hash FROM users WHERE id=?",
        )
        .get(id(c)) as any;
      if (!user) fail("계정을 찾을 수 없습니다.", 404);
      const loginKey = user.username ? `login:${user.id}` : user.email;
      const login = db
        .prepare(
          "SELECT failures,locked_until FROM login_attempts WHERE email=?",
        )
        .get(loginKey) as any;
      const account = db
        .prepare(
          "SELECT failures,locked_until FROM login_attempts WHERE email=?",
        )
        .get(`account:${user.id}`) as any;
      const now = Date.now();
      return c.json({
        id: user.id,
        email: user.email,
        role: user.role,
        must_change_password: !!user.must_change_password,
        uses_initial_password: verifyPassword("0000", user.password_hash),
        login_failures: login?.failures || 0,
        login_locked: (login?.locked_until || 0) > now,
        login_locked_until: login?.locked_until || 0,
        retry_after_seconds: Math.max(
          0,
          Math.ceil(((login?.locked_until || 0) - now) / 1000),
        ),
        account_change_failures: account?.failures || 0,
        account_change_locked: (account?.locked_until || 0) > now,
        active_sessions: (
          db
            .prepare(
              "SELECT COUNT(*) n FROM sessions WHERE user_id=? AND expires_at>?",
            )
            .get(user.id, now) as any
        ).n,
      });
    }),
  );
  app.get(
    "/api/work/admin/audit",
    wrap((c) => {
      role(c, "admin");
      return c.json({
        audit: db
          .prepare(
            "SELECT a.*,u.name AS actor_name FROM admin_audit a JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 50",
          )
          .all(),
      });
    }),
  );
  app.post(
    "/api/work/admin/users/:id/release",
    wrap(async (c) => {
      const u = role(c, "admin"),
        b = await body(c),
        note = text(b.note, "제재 해제 사유", 5, 1000),
        user = id(c);
      db.transaction(() => {
        const profile = db
          .prepare("SELECT * FROM influencer_profiles WHERE user_id=?")
          .get(user) as any;
        if (!profile) fail("인플루언서를 찾을 수 없습니다.", 404);
        if (!profile.blacklisted && profile.blocked_until <= Date.now())
          fail("현재 적용 중인 지원 제한이 없습니다.", 409);
        db.prepare(
          "UPDATE influencer_profiles SET blacklisted=0,blocked_until=0 WHERE user_id=?",
        ).run(user);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(u.id, user, "release", note, Date.now());
        notify(
          db,
          user,
          "운영사 검토로 신규 지원 제한이 해제되었습니다.",
          "/profile",
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.post(
    "/api/work/admin/users/:id/merge",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        target = id(c),
        b = await body(c);
      const user = db
        .prepare("SELECT email,role FROM users WHERE id=?")
        .get(target) as any;
      if (!user || user.role !== "influencer")
        fail("인플루언서를 찾을 수 없습니다.", 404);
      if (b.confirm_email !== user.email)
        fail("유지할 계정의 이메일을 확인해 주세요.", 409);
      if (
        !Array.isArray(b.source_emails) ||
        b.source_emails.some(
          (email: unknown) => typeof email !== "string" || email.length > 254,
        )
      )
        fail("합칠 계정 이메일을 확인해 주세요.");
      return c.json(
        mergeInfluencers(
          db,
          target,
          b.source_emails,
          actor.id,
          b.dry_run !== false,
        ),
      );
    }),
  );
  app.post(
    "/api/work/admin/influencers/blacklist-delete",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        b = await body(c);
      if (
        !Array.isArray(b.emails) ||
        b.emails.length < 1 ||
        b.emails.length > 100 ||
        b.emails.some(
          (email: unknown) =>
            typeof email !== "string" ||
            !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email) ||
            email !== email.toLowerCase(),
        ) ||
        new Set(b.emails).size !== b.emails.length
      )
        fail("중복 없는 인플루언서 이메일을 1~100개 입력해 주세요.");
      const dryRun = b.dry_run !== false;
      if (!dryRun && b.confirm_delete !== true)
        fail("삭제 확인 값이 필요합니다.");
      return c.json(
        db.transaction(() => {
          const accounts = b.emails.map((email: string) => {
            const user = db
              .prepare("SELECT id,name,email,role FROM users WHERE email=?")
              .get(email) as any;
            if (!user) return { email, user: null, applications: [] as any[] };
            if (user.role !== "influencer")
              fail(`인플루언서 계정이 아닙니다: ${email}`, 409);
            const profile = db
              .prepare(
                "SELECT completed_count FROM influencer_profiles WHERE user_id=?",
              )
              .get(user.id) as any;
            const history = db
              .prepare(
                "SELECT 1 FROM historical_activities WHERE user_id=? UNION ALL SELECT 1 FROM activity_certificates WHERE user_id=? LIMIT 1",
              )
              .get(user.id, user.id);
            const applications = db
              .prepare(
                "SELECT id,status,participation_confirmed_at,shipping_address_at,tracking_number FROM applications WHERE influencer_id=?",
              )
              .all(user.id) as any[];
            if (
              profile.completed_count ||
              history ||
              applications.some(
                (a) =>
                  !["applied", "rejected", "selected"].includes(a.status) ||
                  a.participation_confirmed_at ||
                  a.shipping_address_at ||
                  a.tracking_number,
              )
            )
              fail(
                `활동 또는 배송 진행 이력이 있어 삭제할 수 없습니다: ${email}`,
                409,
              );
            if (
              db
                .prepare(
                  "SELECT 1 FROM email_outbox WHERE status='sending' AND application_id IN (SELECT id FROM applications WHERE influencer_id=?) LIMIT 1",
                )
                .get(user.id)
            )
              fail(`메일 발송이 진행 중입니다: ${email}`, 409);
            return { email, user, applications };
          });
          const summary = {
            accounts: accounts.filter((a: any) => a.user).length,
            blocked_emails: b.emails.length,
            applications_removed: accounts.reduce(
              (sum: number, a: any) => sum + a.applications.length,
              0,
            ),
            selected_removed: accounts.reduce(
              (sum: number, a: any) =>
                sum +
                a.applications.filter((app: any) => app.status === "selected")
                  .length,
              0,
            ),
            emails: b.emails,
            deleted: !dryRun,
          };
          if (dryRun) return summary;
          for (const { email, user, applications } of accounts) {
            db.prepare(
              "INSERT OR IGNORE INTO blocked_emails(email,created_at,actor_id) VALUES(?,?,?)",
            ).run(email, Date.now(), actor.id);
            if (!user) continue;
            for (const application of applications) {
              db.prepare(
                "DELETE FROM email_attempts WHERE email_id IN (SELECT id FROM email_outbox WHERE application_id=?)",
              ).run(application.id);
              db.prepare("DELETE FROM email_outbox WHERE application_id=?").run(
                application.id,
              );
              db.prepare(
                "DELETE FROM application_events WHERE application_id=?",
              ).run(application.id);
            }
            db.prepare("DELETE FROM applications WHERE influencer_id=?").run(
              user.id,
            );
            db.prepare("DELETE FROM notifications WHERE user_id=?").run(
              user.id,
            );
            db.prepare(
              "DELETE FROM onboarding_submissions WHERE user_id=?",
            ).run(user.id);
            db.prepare(
              "UPDATE onboarding_submissions SET reviewer_id=NULL WHERE reviewer_id=?",
            ).run(user.id);
            db.prepare(
              "UPDATE application_events SET actor_id=NULL WHERE actor_id=?",
            ).run(user.id);
            db.prepare(
              "UPDATE admin_audit SET target_user_id=NULL WHERE target_user_id=?",
            ).run(user.id);
            db.prepare("DELETE FROM login_attempts WHERE email IN (?,?)").run(
              user.email,
              `login:${user.id}`,
            );
            db.prepare("DELETE FROM users WHERE id=?").run(user.id);
          }
          db.prepare(
            "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'blacklist_delete',?,?)",
          ).run(actor.id, JSON.stringify(summary), Date.now());
          return summary;
        })(),
      );
    }),
  );
  app.post(
    "/api/work/admin/influencers/unblock-email",
    wrap(async (c) => {
      const actor = role(c, "admin"), b = await body(c);
      const email = text(b.email, "이메일", 3, 254).toLowerCase();
      if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email))
        fail("올바른 이메일 주소를 입력해 주세요.");
      const removed = db.transaction(() => {
        const result = db.prepare("DELETE FROM blocked_emails WHERE email=?").run(email);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'email_unblock',?,?)")
          .run(actor.id, JSON.stringify({ email, removed: result.changes }), Date.now());
        return result.changes;
      })();
      return c.json({ email, unblocked: removed > 0 });
    }),
  );
  app.delete(
    "/api/work/admin/users/:id",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        target = id(c),
        b = await body(c);
      db.transaction(() => {
        const user = db
          .prepare("SELECT id,name,email,role FROM users WHERE id=?")
          .get(target) as any;
        if (!user || user.role !== "influencer")
          fail("인플루언서를 찾을 수 없습니다.", 404);
        if (b.confirm_email !== user.email || b.confirm_name !== user.name)
          fail("삭제할 계정의 이름과 이메일을 확인해 주세요.", 409);
        const profile = db
          .prepare(
            "SELECT completed_count FROM influencer_profiles WHERE user_id=?",
          )
          .get(target) as any;
        const hasActivities = db
          .prepare(
            "SELECT 1 FROM historical_activities WHERE user_id=? UNION ALL SELECT 1 FROM activity_certificates WHERE user_id=? LIMIT 1",
          )
          .get(target, target);
        const progressed = db
          .prepare(
            "SELECT 1 FROM applications WHERE influencer_id=? AND status NOT IN ('applied','rejected') LIMIT 1",
          )
          .get(target);
        if (profile.completed_count || hasActivities || progressed)
          fail("선정 또는 활동 이력이 있는 계정은 삭제할 수 없습니다.", 409);
        const applicationIds = (
          db
            .prepare("SELECT id FROM applications WHERE influencer_id=?")
            .all(target) as { id: number }[]
        ).map((a) => a.id);
        for (const applicationId of applicationIds) {
          db.prepare(
            "DELETE FROM email_attempts WHERE email_id IN (SELECT id FROM email_outbox WHERE application_id=?)",
          ).run(applicationId);
          db.prepare("DELETE FROM email_outbox WHERE application_id=?").run(
            applicationId,
          );
          db.prepare(
            "DELETE FROM application_events WHERE application_id=?",
          ).run(applicationId);
        }
        db.prepare("DELETE FROM applications WHERE influencer_id=?").run(
          target,
        );
        db.prepare("DELETE FROM notifications WHERE user_id=?").run(target);
        db.prepare("DELETE FROM onboarding_submissions WHERE user_id=?").run(
          target,
        );
        db.prepare(
          "UPDATE onboarding_submissions SET reviewer_id=NULL WHERE reviewer_id=?",
        ).run(target);
        db.prepare(
          "UPDATE application_events SET actor_id=NULL WHERE actor_id=?",
        ).run(target);
        db.prepare(
          "UPDATE admin_audit SET target_user_id=NULL WHERE target_user_id=?",
        ).run(target);
        db.prepare("DELETE FROM login_attempts WHERE email IN (?,?)").run(
          user.email,
          `login:${target}`,
        );
        db.prepare("DELETE FROM users WHERE id=?").run(target);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,?,?,?)",
        ).run(
          actor.id,
          "influencer_delete",
          JSON.stringify({
            user_id: target,
            name: user.name,
            applications_removed: applicationIds.length,
          }),
          Date.now(),
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.put(
    "/api/work/admin/users/:id/email",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        target = id(c),
        b = await body(c);
      db.transaction(() => {
        const user = db
          .prepare("SELECT id,email,role FROM users WHERE id=?")
          .get(target) as any;
        if (!user || user.role !== "influencer")
          fail("인플루언서를 찾을 수 없습니다.", 404);
        if (b.confirm_email !== user.email)
          fail("변경 전 이메일을 확인해 주세요.", 409);
        const email = text(b.email, "이메일", 3, 254).toLowerCase();
        if (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email))
          fail("이메일 형식을 확인해 주세요.");
        if (
          db
            .prepare(
              "SELECT id FROM users WHERE (email=? OR username=?) AND id!=?",
            )
            .get(email, email, target)
        )
          fail("이미 사용 중인 이메일입니다.", 409);
        if (email === user.email) return;
        db.prepare("UPDATE users SET email=? WHERE id=?").run(email, target);
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(target);
        db.prepare("DELETE FROM login_attempts WHERE email IN (?,?,?)").run(
          user.email,
          email,
          `login:${target}`,
        );
        db.prepare(
          "UPDATE email_outbox SET recipient=? WHERE application_id IN (SELECT id FROM applications WHERE influencer_id=?) AND status IN ('pending','failed')",
        ).run(email, target);
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(
          actor.id,
          target,
          "account_email",
          JSON.stringify({ previous_email: user.email, email }),
          Date.now(),
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/admin/users/:id/shipping-profile",
    wrap(async (c) => {
      role(c, "admin");
      const profile = db
        .prepare(
          `SELECT u.name, u.email, u.phone, p.recipient_name, p.shipping_phone,
                  p.postal_code, p.address, p.address_detail
           FROM users u JOIN influencer_profiles p ON p.user_id=u.id
           WHERE u.id=? AND u.role='influencer'`,
        )
        .get(id(c));
      if (!profile) fail("인플루언서를 찾을 수 없습니다.", 404);
      return c.json(profile);
    }),
  );
  app.put(
    "/api/work/admin/users/:id/profile",
    wrap(async (c) => {
      const actor = role(c, "admin"),
        target = id(c),
        b = await body(c);
      db.transaction(() => {
        const user = db
          .prepare("SELECT id,name,role FROM users WHERE id=?")
          .get(target) as any;
        if (!user || user.role !== "influencer")
          fail("인플루언서를 찾을 수 없습니다.", 404);
        const profile = db
          .prepare("SELECT * FROM influencer_profiles WHERE user_id=?")
          .get(target) as any;
        const name = text(b.name ?? user.name, "이름", 2, 60);
        const phone = text(b.phone ?? profile.phone, "연락처", 0, 30);
        const social = text(
          b.social_url ?? profile.social_url,
          "SNS 프로필 URL",
          0,
          500,
        );
        const followers = integer(
          b.followers ?? profile.followers,
          "팔로워 수",
          0,
          100_000_000,
        );
        if (phone && !/^[+0-9 ()-]{8,30}$/.test(phone))
          fail("연락처 형식을 확인해 주세요.");
        if (social && !socialProfileUrl(social))
          fail("올바른 HTTP/HTTPS SNS 프로필 링크를 입력해 주세요.");
        const nationality =
          b.nationality === undefined
            ? profile.nationality
            : nationalityValue(b.nationality);
        const reviewed = profileComplete({
          ...profile,
          phone,
          social_url: social,
          followers,
          import_review_required: 0,
        });
        db.prepare("UPDATE users SET name=?,phone=? WHERE id=?").run(
          name,
          phone,
          target,
        );
        db.prepare(
          "UPDATE influencer_profiles SET phone=?,social_url=?,followers=?,nationality=?,import_review_required=? WHERE user_id=?",
        ).run(
          phone,
          social,
          followers,
          nationality,
          reviewed &&
            ["phone", "social_url", "followers"].some((field) =>
              Object.hasOwn(b, field),
            )
            ? 0
            : profile.import_review_required,
          target,
        );
        db.prepare(
          "INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(?,?,?,?,?)",
        ).run(
          actor.id,
          target,
          "profile_edit",
          JSON.stringify({
            fields: [
              "name",
              "phone",
              "social_url",
              "followers",
              "nationality",
            ].filter((field) => Object.hasOwn(b, field)),
          }),
          Date.now(),
        );
      })();
      return c.json({ success: true });
    }),
  );
  app.get(
    "/api/work/admin/users/:id/history",
    wrap((c) => {
      role(c, "admin");
      return c.json({
        history: historicalActivities(db, id(c)),
        certificate: certificateSummary(db, id(c)),
        applications: db
          .prepare(
            `SELECT a.*,c.title,u.name AS brand_name FROM applications a JOIN campaigns c ON c.id=a.campaign_id JOIN users u ON u.id=c.brand_id WHERE a.influencer_id=? ORDER BY a.id DESC`,
          )
          .all(id(c)),
      });
    }),
  );
  app.get(
    "/api/work/admin/alerts",
    wrap((c) => {
      role(c, "admin");
      return c.json({
        alerts: db
          .prepare(
            `SELECT a.id,a.status,c.title,c.review_required,c.draft_date,c.final_date,c.draft_due,c.final_due,u.name FROM applications a JOIN campaigns c ON c.id=a.campaign_id JOIN users u ON u.id=a.influencer_id WHERE a.status='no_show' OR (a.status IN ('selected','shipping','revision_requested','draft_approved') AND CASE WHEN a.status='draft_approved' OR c.review_required=0 THEN c.final_due WHEN a.status='revision_requested' AND a.revision_due>0 THEN a.revision_due ELSE c.draft_due END<?) ORDER BY a.updated_at DESC LIMIT 100`,
          )
          .all(Date.now() + 86400_000),
      });
    }),
  );
  app.post(
    "/api/work/admin/sweep",
    wrap((c) => {
      role(c, "admin");
      return c.json(sweepDeadlines(db));
    }),
  );
  app.get(
    "/api/work/campaigns/:id/shipments.xlsx",
    wrap(async (c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u, true);
      const rows = db
        .prepare(
          "SELECT a.id AS application_id,u.name,a.phone,a.address,a.carrier,a.tracking_number,a.recipient_name,a.postal_code,a.address_detail FROM applications a JOIN users u ON u.id=a.influencer_id WHERE a.campaign_id=? AND a.status IN ('selected','shipping','final_submitted') AND a.address!='' AND (a.status='shipping' OR a.participation_confirmed_at>0) ORDER BY a.id",
        )
        .all(campaign.id);
      const book = new ExcelJS.Workbook(),
        sheet = book.addWorksheet("배송");
      sheet.columns = [
        { header: "application_id", key: "application_id", width: 16 },
        { header: "name", key: "name", width: 20 },
        { header: "phone", key: "phone", width: 20 },
        { header: "address", key: "address", width: 50 },
        { header: "carrier", key: "carrier", width: 20 },
        { header: "tracking_number", key: "tracking_number", width: 25 },
        { header: "recipient_name", key: "recipient_name", width: 20 },
        { header: "postal_code", key: "postal_code", width: 15 },
        { header: "address_detail", key: "address_detail", width: 30 },
      ];
      sheet.addRows(rows);
      sheet.getRow(1).font = { bold: true };
      sheet.getColumn("phone").numFmt = "@";
      sheet.getColumn("postal_code").numFmt = "@";
      sheet.getColumn("tracking_number").numFmt = "@";
      const buffer = await book.xlsx.writeBuffer();
      return new Response(buffer as any, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="campaign-${campaign.id}-shipping.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }),
  );
  app.get(
    "/api/work/campaigns/:id/results.xlsx",
    wrap(async (c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u, true);
      const rows = db
        .prepare(
          `SELECT a.id,u.name,a.status,a.draft_url,a.final_url,
            COALESCE((SELECT group_concat(url, char(10)) FROM application_content_links WHERE application_id=a.id),a.final_url) AS all_final_urls,
            a.best,a.views,p.tier,p.completed_count,p.onboarding_approved,a.consent_version FROM applications a JOIN users u ON u.id=a.influencer_id JOIN influencer_profiles p ON p.user_id=u.id WHERE a.campaign_id=? ORDER BY a.id`,
        )
        .all(campaign.id);
      const book = new ExcelJS.Workbook(),
        sheet = book.addWorksheet("결과");
      sheet.columns = [
        { header: "지원 ID", key: "id", width: 10 },
        { header: "인플루언서", key: "name", width: 20 },
        { header: "상태", key: "status", width: 20 },
        { header: "초안 URL", key: "draft_url", width: 50 },
        { header: "최종 SNS URL", key: "final_url", width: 50 },
        { header: "전체 SNS URL", key: "all_final_urls", width: 60 },
        { header: "Best", key: "best", width: 10 },
        { header: "확인 조회수", key: "views", width: 15 },
        { header: "등급", key: "tier", width: 15 },
        { header: "동의 버전", key: "consent_version", width: 25 },
      ];
      sheet.addRows(
        rows.map((row: any) => ({
          ...row,
          tier: tierLabel(
            row.tier,
            row.completed_count,
            row.onboarding_approved,
          ),
        })),
      );
      sheet.getRow(1).font = { bold: true };
      return new Response((await book.xlsx.writeBuffer()) as any, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="campaign-${campaign.id}-results.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }),
  );
  app.post(
    "/api/work/campaigns/:id/shipments/import",
    wrap(async (c) => {
      const u = current(c),
        campaign = campaignFor(db, id(c), u, true),
        b = await body(c);
      if (
        typeof b.file !== "string" ||
        b.file.length > 2_800_000 ||
        !/^[A-Za-z0-9+/]+=*$/.test(b.file)
      )
        fail("2MB 이하 XLSX 파일을 선택해 주세요.");
      const buffer = Buffer.from(b.file, "base64");
      validateWorkbookArchive(buffer);
      const book = new ExcelJS.Workbook();
      try {
        await book.xlsx.load(buffer as any);
      } catch {
        fail("읽을 수 없는 XLSX 파일입니다.");
      }
      const sheet = book.worksheets[0];
      if (
        !sheet ||
        sheet.rowCount < 2 ||
        sheet.rowCount > 501 ||
        sheet.columnCount > 20
      )
        fail("1~500개 송장 행이 있는 파일을 선택해 주세요.");
      const headers = new Map<string, number>();
      sheet
        .getRow(1)
        .eachCell((cell, index) => headers.set(String(cell.value), index));
      if (
        !["application_id", "carrier", "tracking_number"].every((key) =>
          headers.has(key),
        )
      )
        fail("application_id, carrier, tracking_number 열이 필요합니다.");
      const rows: any[] = [],
        seen = new Set<number>();
      for (let i = 2; i <= sheet.rowCount; i++) {
        const row = sheet.getRow(i);
        if (row.actualCellCount === 0) continue;
        const value = (key: string) => row.getCell(headers.get(key)!).value;
        const n = integer(Number(value("application_id")), "지원 ID", 1);
        if (seen.has(n)) fail(`${i}행: 중복 지원 ID입니다.`);
        seen.add(n);
        const a = applicationFor(db, n, u);
        if (
          a.campaign_id !== campaign.id ||
          !["selected", "shipping", "final_submitted"].includes(a.status)
        )
          fail(`${i}행: 해당 캠페인의 선정/배송 단계가 아닙니다.`);
        if (
          a.consent_version.startsWith("external-form-v2") &&
          (!a.secondary_use_consent || !a.original_delivery_consent)
        )
          fail(`${i}행: 발송 전에 필수 동의가 필요합니다.`, 409);
        if (!a.address || !a.phone)
          fail(`${i}행: 선정자의 배송지가 아직 등록되지 않았습니다.`);
        if (a.status === "selected" && !a.participation_confirmed_at)
          fail(`${i}행: 인플루언서의 캠페인 참여 확인이 필요합니다.`, 409);
        const carrier = text(value("carrier"), "택배사", 2, 40),
          tracking = text(value("tracking_number"), "송장번호", 5, 40);
        if (!/^[A-Za-z0-9-]+$/.test(tracking))
          fail(`${i}행: 송장번호 형식을 확인해 주세요.`);
        rows.push({ a, carrier, tracking });
      }
      if (!rows.length) fail("처리할 송장이 없습니다.");
      db.transaction(() => {
        if (campaignFor(db, campaign.id, u, true).status === "completed")
          fail("종료된 캠페인입니다.", 409);
        for (const { a, carrier, tracking } of rows) {
          db.prepare(
            "UPDATE applications SET status=CASE WHEN status='final_submitted' THEN status ELSE 'shipping' END,carrier=?,tracking_number=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
          ).run(carrier, tracking, a.id);
          event(db, a, u.id, a.status === "final_submitted" ? "final_submitted" : "shipping", `${carrier} · ${tracking}`);
          notify(
            db,
            a.influencer_id,
            `${campaign.title}: 배송정보가 등록되었습니다.`,
            `/applications/${a.id}`,
          );
        }
      })();
      return c.json({ imported: rows.length });
    }),
  );
}
