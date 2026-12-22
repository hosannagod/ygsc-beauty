import { registerAnnouncements } from "./announcements.js";
import { language } from "./i18n.js";
import { workspacePage } from "./workspace-view.js";
import { registerWorkflow } from "./workflow-api.js";
import { registerLiveDesk } from "./live-desk.js";
import { registerLiveCatalog } from "./live-catalog.js";
import { registerLiveCommerce } from "./live-commerce.js";
import { registerLiveFlowDemo } from "./live-flow-demo.js";
import { registerLiveContracts } from "./live-contracts.js";
import { registerLiveSamples } from "./live-samples.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { createHash, randomBytes } from "node:crypto";
import { openDb, hashPassword, verifyPassword, type User } from "./db.js";
import { emailConfig, sendPasswordResetEmail } from "./email.js";
import { page } from "./views.js";
import { continueCampaignPage, publicCampaignsPage, type PublicCampaign } from "./public-campaign-pages.js";

const selectUser = "id, email, name, role, must_change_password, username, suspended_at";
const roles = ["admin", "brand", "influencer"] as const;
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const dummyHash = hashPassword("unused-comparison-password");
export function createApp(
  db: ReturnType<typeof openDb>,
  production = false,
  publicOrigin?: string,
  allowedOrigins: readonly string[] = [],
  mailFetch: typeof fetch = fetch,
) {
  const app = new Hono<{ Variables: { user: User | null } }>();
  app.use(
    "*",
    bodyLimit({
      maxSize: 3 * 1024 * 1024,
      onError: (c) => c.json({ error: "요청 크기가 너무 큽니다." }, 413),
    }),
  );
  const cookie = production ? "__Host-seoul_session" : "seoul_session";
  app.use("*", async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "same-origin");
    c.header("Cache-Control", "no-store");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' blob: https://www.google-analytics.com https://region1.google-analytics.com; script-src 'self' https://t1.kakaocdn.net https://www.googletagmanager.com; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com; frame-src https://postcode.map.daum.net https://postcode.map.kakao.com; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    if (!["GET", "HEAD"].includes(c.req.method)) {
      const origin = c.req.header("Origin");
      const requestOrigin = new URL(c.req.url);
      if (production) requestOrigin.protocol = "https:";
      if (
        origin &&
        ![publicOrigin || requestOrigin.origin, ...allowedOrigins].includes(
          origin,
        )
      )
        return c.json({ error: "허용되지 않은 요청입니다." }, 403);
      if (c.req.header("Sec-Fetch-Site") === "cross-site")
        return c.json({ error: "허용되지 않은 요청입니다." }, 403);
      if (!c.req.header("Content-Type")?.startsWith("application/json"))
        return c.json({ error: "JSON 요청이 필요합니다." }, 415);
    }
    const token = getCookie(c, cookie);
    c.set(
      "user",
      token
        ? (db
            .prepare(
              `SELECT ${selectUser
                .split(", ")
                .map((x) => "u." + x)
                .join(
                  ", ",
                )} FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.suspended_at=0`,
            )
            .get(digest(token), Date.now()) as User) || null
        : null,
    );
    if (
      c.get("user")?.must_change_password &&
      ![
        "/account",
        "/api/account",
        "/api/me",
        "/api/logout",
        "/password-reset",
        "/api/password-reset/request",
        "/api/password-reset/confirm",
        "/health",
        "/live/apply",
      ].includes(c.req.path) &&
      !c.req.path.startsWith("/live/complete/") &&
      !c.req.path.startsWith("/api/live/") &&
      !c.req.path.startsWith("/assets/")
    ) {
      return c.req.path.startsWith("/api/")
        ? c.json(
            {
              error: "임시 비밀번호를 먼저 변경해 주세요.",
              redirect: "/account",
            },
            403,
          )
        : c.redirect("/account");
    }
    await next();
  });
  registerAnnouncements(app, db);
  function session(c: any, user: User) {
    const previous = getCookie(c, cookie);
    if (previous)
      db.prepare("DELETE FROM sessions WHERE token_hash=?").run(
        digest(previous),
      );
    db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(Date.now());
    const token = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(
      digest(token),
      user.id,
      Date.now() + 8 * 3600_000,
    );
    setCookie(c, cookie, token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: production,
      path: "/",
      maxAge: 8 * 3600,
    });
  }
  app.get("/health", (c) => {
    db.prepare("SELECT 1").get();
    return c.json({ status: "ok" });
  });
  const recruitingPreviews = () => db.prepare(`SELECT c.id,c.title,c.title_en,c.product,c.recruit_date,u.name AS brand_name,
    (SELECT ci.id FROM campaign_images ci WHERE ci.campaign_id=c.id ORDER BY ci.position,ci.id LIMIT 1) AS thumbnail_id
    FROM campaigns c JOIN users u ON u.id=c.brand_id
    WHERE c.deleted_at=0 AND c.is_draft=0 AND c.status='recruiting'
      AND c.recruit_start<=? AND c.recruit_due>?
    ORDER BY c.recruit_due DESC,c.id DESC LIMIT 3`).all(Date.now(), Date.now()) as {
      id: number; title: string; title_en: string; product: string; recruit_date: string; brand_name: string; thumbnail_id: number | null;
    }[];
  const publicCampaign = (id: number) => db.prepare(`SELECT c.id,c.title,c.title_en,c.product,c.recruit_date,u.name AS brand_name,
    (SELECT ci.id FROM campaign_images ci WHERE ci.campaign_id=c.id ORDER BY ci.position,ci.id LIMIT 1) AS thumbnail_id
    FROM campaigns c JOIN users u ON u.id=c.brand_id
    WHERE c.id=? AND c.deleted_at=0 AND c.is_draft=0`).get(id) as PublicCampaign | undefined;
  const authPreviews = (campaignId?: string) => {
    if (campaignId && /^[1-9]\d{0,8}$/.test(campaignId)) {
      const selected = publicCampaign(Number(campaignId));
      if (selected) return [selected];
    }
    return recruitingPreviews();
  };
  const openCampaigns = () => {
    const now = Date.now();
    return db.prepare(`SELECT c.id,c.title,c.title_en,c.product,c.recruit_date,u.name AS brand_name,
      (SELECT ci.id FROM campaign_images ci WHERE ci.campaign_id=c.id ORDER BY ci.position,ci.id LIMIT 1) AS thumbnail_id
      FROM campaigns c JOIN users u ON u.id=c.brand_id
      WHERE c.deleted_at=0 AND c.is_draft=0 AND c.status='recruiting' AND c.recruit_start<=? AND c.recruit_due>?
      ORDER BY c.recruit_due,c.id`).all(now, now) as PublicCampaign[];
  };
  app.get("/", (c) => {
    if (c.get("user")) return c.redirect("/dashboard");
    const campaigns = openCampaigns();
    return c.html(publicCampaignsPage(language(c.req.header("Cookie"), c.get("user")?.role), campaigns, campaigns.length));
  });
  app.get("/continue/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id < 1) return c.notFound();
    const campaign = publicCampaign(id);
    if (!campaign) return c.notFound();
    if (c.get("user")) return c.redirect(`/campaigns/${id}`);
    return c.html(continueCampaignPage(language(c.req.header("Cookie"), c.get("user")?.role), campaign));
  });
  app.get("/login", (c) =>
    c.get("user")
      ? c.redirect("/dashboard")
      : c.html(page("login", undefined, language(c.req.header("Cookie"), c.get("user")?.role), authPreviews(c.req.query("campaign")))),
  );
  app.get("/register", (c) =>
    c.get("user")
      ? c.redirect("/dashboard")
      : c.html(page("register", undefined, language(c.req.header("Cookie"), c.get("user")?.role), authPreviews(c.req.query("campaign")))),
  );
  app.get("/api/public/campaigns/:id/thumbnail", (c) => {
    const campaignId = Number(c.req.param("id"));
    if (!Number.isSafeInteger(campaignId) || campaignId < 1) return c.notFound();
    const row = db.prepare(`SELECT ci.data FROM campaigns c JOIN campaign_images ci ON ci.id=(
      SELECT id FROM campaign_images WHERE campaign_id=c.id ORDER BY position,id LIMIT 1)
      WHERE c.id=? AND c.deleted_at=0 AND c.is_draft=0 AND c.status='recruiting'
        AND c.recruit_start<=? AND c.recruit_due>?`).get(campaignId, Date.now(), Date.now()) as { data: Buffer } | undefined;
    if (!row) return c.notFound();
    return new Response(new Uint8Array(row.data), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" },
    });
  });
  app.get("/forgot-password", (c) =>
    c.html(page("forgot-password", undefined, language(c.req.header("Cookie"), c.get("user")?.role))),
  );
  app.get("/password-reset", (c) =>
    c.html(page("reset-password", undefined, language(c.req.header("Cookie"), c.get("user")?.role))),
  );
  app.get("/dashboard", (c) =>
    c.get("user")
      ? c.redirect(`/dashboard/${c.get("user")!.role}`)
      : c.redirect("/login"),
  );
  app.get("/dashboard/:role", (c) => {
    const user = c.get("user");
    if (!user) return c.redirect("/login");
    if (c.req.param("role") !== user.role)
      return c.html(
        page("forbidden", user, language(c.req.header("Cookie"), c.get("user")?.role)),
        403,
      );
    return c.html(workspacePage(user, language(c.req.header("Cookie"), c.get("user")?.role)));
  });
  for (const path of [
    "/campaigns",
    "/campaigns/new",
    "/campaigns/:id",
    "/applications",
    "/applications/:id",
    "/profile",
    "/account",
    "/notifications",
    "/announcements",
    "/admin/users",
    "/admin/settings",
    "/admin/address-test",
  ])
    app.get(path, (c) => {
      const user = c.get("user");
      if (!user) {
        if (path === "/campaigns") {
          const campaigns = openCampaigns();
          return c.html(publicCampaignsPage(language(c.req.header("Cookie"), c.get("user")?.role), campaigns, campaigns.length));
        }
        return c.redirect(path === "/campaigns/:id" ? `/continue/${c.req.param("id")}` : "/login");
      }
      if (
        (path.startsWith("/admin/") && user.role !== "admin") ||
        (path === "/profile" && user.role !== "influencer") ||
        (path === "/applications" && user.role !== "influencer") ||
        (path === "/campaigns/new" && !["brand", "admin"].includes(user.role))
      )
        return c.html(
          page("forbidden", user, language(c.req.header("Cookie"), c.get("user")?.role)),
          403,
        );
      return c.html(workspacePage(user, language(c.req.header("Cookie"), c.get("user")?.role)));
    });
  app.get("/api/me", (c) =>
    c.get("user")
      ? c.json({ user: c.get("user") })
      : c.json({ error: "로그인이 필요합니다." }, 401),
  );
  app.get("/api/account", (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "로그인이 필요합니다." }, 401);
    return c.json({
      account: db
        .prepare(
          "SELECT id,CASE WHEN email=username THEN '' ELSE email END AS email,username,name,role,brand_name,contact_name,phone,must_change_password FROM users WHERE id=?",
        )
        .get(user.id),
    });
  });
  app.put("/api/account", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "로그인이 필요합니다." }, 401);
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body.current_password !== "string" ||
      body.current_password.length > 128
    )
      return c.json({ error: "현재 비밀번호를 입력해 주세요." }, 400);
    const saved = db
      .prepare("SELECT * FROM users WHERE id=?")
      .get(user.id) as any;
    const attemptKey = `account:${user.id}`;
    const attempt = db
      .prepare("SELECT * FROM login_attempts WHERE email=?")
      .get(attemptKey) as any;
    if (attempt?.locked_until > Date.now())
      return c.json({ error: "잠시 후 다시 시도해 주세요." }, 429);
    if (!verifyPassword(body.current_password, saved.password_hash)) {
      const failures =
        attempt?.locked_until && attempt.locked_until <= Date.now()
          ? 1
          : (attempt?.failures || 0) + 1;
      db.prepare(
        "INSERT INTO login_attempts VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until",
      ).run(attemptKey, failures, failures >= 5 ? Date.now() + 15 * 60_000 : 0);
      return c.json({ error: "현재 비밀번호가 일치하지 않습니다." }, 400);
    }
    const field = (key: string, fallback: string) =>
      typeof body[key] === "string"
        ? body[key].trim()
        : body[key] === undefined
          ? fallback
          : "";
    const email = (
      field("email", saved.email) ||
      (saved.username ?? "")
    ).toLowerCase();
    const usernameBrand = user.role === "brand" && !!saved.username;
    const name = field("name", saved.name),
      phone = field("phone", saved.phone);
    const brandName = field("brand_name", saved.brand_name),
      contactName = field("contact_name", saved.contact_name);
    if (
      (!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email) &&
        !(usernameBrand && email === saved.username)) ||
      email.length > 254 ||
      (!/^[+0-9 ()-]{8,30}$/.test(phone) && !(usernameBrand && !phone)) ||
      (user.role === "brand"
        ? brandName.length < 2 ||
          brandName.length > 80 ||
          (contactName.length < 2 && !(usernameBrand && !contactName)) ||
          contactName.length > 60
        : name.length < 2 || name.length > 60)
    )
      return c.json({ error: "이름·이메일·연락처를 확인해 주세요." }, 400);
    const password = body.new_password;
    if (saved.must_change_password && !password)
      return c.json({ error: "임시 비밀번호를 먼저 변경해 주세요." }, 400);
    if (
      password !== undefined &&
      (typeof password !== "string" ||
        (password !== "" &&
          (password.length < 12 ||
            password.length > 128 ||
            password !== body.confirm_password)))
    )
      return c.json(
        {
          error: "새 비밀번호는 12~128자로 입력하고 확인 값과 일치해야 합니다.",
        },
        400,
      );
    const duplicate = db
      .prepare("SELECT id FROM users WHERE email=? AND id!=?")
      .get(email, user.id);
    if (duplicate)
      return c.json({ error: "이미 사용 중인 이메일입니다." }, 409);
    if (db.prepare("SELECT 1 FROM blocked_emails WHERE email=?").get(email))
      return c.json({ error: "사용할 수 없는 이메일입니다." }, 403);
    const nextName = user.role === "brand" ? brandName : name;
    db.transaction(() => {
      db.prepare(
        "UPDATE users SET email=?,name=?,phone=?,brand_name=?,contact_name=?,password_hash=? WHERE id=?",
      ).run(
        email,
        nextName,
        phone,
        user.role === "brand" ? brandName : saved.brand_name,
        user.role === "brand" ? contactName : saved.contact_name,
        password ? hashPassword(password) : saved.password_hash,
        user.id,
      );
      if (user.role === "influencer") {
        db.prepare(
          "UPDATE influencer_profiles SET phone=? WHERE user_id=?",
        ).run(phone, user.id);
        if (email !== saved.email)
          db.prepare(
            "UPDATE email_outbox SET recipient=? WHERE application_id IN (SELECT id FROM applications WHERE influencer_id=?) AND status IN ('pending','failed')",
          ).run(email, user.id);
      }
      db.prepare("DELETE FROM login_attempts WHERE email=?").run(attemptKey);
      if (email !== saved.email || password)
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
      if (password)
        db.prepare("UPDATE users SET must_change_password=0 WHERE id=?").run(
          user.id,
        );
    })();
    // Rotate this session after credential changes; all other sessions stay revoked.
    if (email !== saved.email || password)
      session(c, { ...user, email, name: nextName });
    return c.json({
      success: true,
      credentials_changed: email !== saved.email || !!password,
    });
  });
  app.post("/api/register", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body.email !== "string" ||
      typeof body.password !== "string" ||
      !["brand", "influencer"].includes(body.role)
    )
      return c.json({ error: "입력 내용을 확인해 주세요." }, 400);
    const email = body.email.trim().toLowerCase(),
      name =
        typeof (body.role === "brand" ? body.brand_name : body.name) ===
        "string"
          ? (body.role === "brand" ? body.brand_name : body.name).trim()
          : "";
    const contactName =
      body.role === "brand" && typeof body.contact_name === "string"
        ? body.contact_name.trim()
        : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 ||
      typeof name !== "string" ||
      name.length < 2 ||
      name.length > 60 ||
      body.password.length < 8 ||
      body.password.length > 128 ||
      !/^[+0-9 ()-]{8,30}$/.test(phone) ||
      (body.role === "brand" &&
        (contactName.length < 2 || contactName.length > 60))
    )
      return c.json(
        {
          error:
            "이메일, 이름·브랜드명·담당자명(2~60자), 연락처, 비밀번호(8~128자)를 확인해 주세요.",
        },
        400,
      );
    if (db.prepare("SELECT id FROM users WHERE email=?").get(email))
      return c.json({ error: "이미 사용 중인 이메일입니다." }, 409);
    if (db.prepare("SELECT 1 FROM blocked_emails WHERE email=?").get(email))
      return c.json({ error: "가입할 수 없는 이메일입니다." }, 403);
    const user = db.transaction(() => {
      const result = db
        .prepare(
          "INSERT INTO users (email,name,role,password_hash,brand_name,contact_name,phone) VALUES (?,?,?,?,?,?,?)",
        )
        .run(
          email,
          name,
          body.role,
          hashPassword(body.password),
          body.role === "brand" ? name : "",
          contactName,
          phone,
        );
      if (body.role === "influencer")
        db.prepare(
          "UPDATE influencer_profiles SET phone=? WHERE user_id=?",
        ).run(phone, result.lastInsertRowid);
      return db
        .prepare(`SELECT ${selectUser} FROM users WHERE id=?`)
        .get(result.lastInsertRowid) as User;
    })();
    session(c, user);
    return c.json({ user, redirect: `/dashboard/${user.role}` }, 201);
  });
  app.post("/api/login", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (
      !body ||
      typeof body.email !== "string" ||
      typeof body.password !== "string" ||
      body.email.length > 254 ||
      body.password.length > 128
    )
      return c.json({ error: "입력 내용을 확인해 주세요." }, 400);
    const identifier = body.email.trim().toLowerCase();
    const user = db
      .prepare(
        `SELECT ${selectUser}, password_hash FROM users WHERE email=? OR username=?`,
      )
      .get(identifier, identifier) as
      (User & { password_hash: string }) | undefined;
    const email = user?.username ? `login:${user.id}` : identifier;
    const attempt = db
      .prepare("SELECT * FROM login_attempts WHERE email=?")
      .get(email) as any;
    if (attempt?.locked_until > Date.now())
      return c.json(
        { error: "로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요." },
        429,
      );
    if (
      !verifyPassword(body.password, user?.password_hash || dummyHash) ||
      !user
    ) {
      const failures =
        attempt?.locked_until > 0 ? 1 : (attempt?.failures || 0) + 1;
      db.prepare(
        "INSERT INTO login_attempts VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET failures=excluded.failures, locked_until=excluded.locked_until",
      ).run(email, failures, failures >= 5 ? Date.now() + 15 * 60_000 : 0);
      return c.json(
        { error: "아이디 또는 비밀번호가 올바르지 않습니다." },
        401,
      );
    }
    if (user.suspended_at)
      return c.json({ error: "사용이 중지된 계정입니다." }, 403);
    db.prepare("DELETE FROM login_attempts WHERE email=?").run(email);
    const safeUser: User = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      must_change_password: user.must_change_password,
      username: user.username,
    };
    session(c, safeUser);
    return c.json({
      user: safeUser,
      redirect: user.must_change_password
        ? "/account"
        : `/dashboard/${user.role}`,
    });
  });
  app.post("/api/password-reset/request", async (c) => {
    const payload = await c.req.json().catch(() => null);
    const email =
      typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (
      email.length > 254 ||
      !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email)
    )
      return c.json({ error: "올바른 이메일 주소를 입력해 주세요." }, 400);
    const now = Date.now();
    const emailHash = digest(email);
    const user = db
      .prepare("SELECT id,email FROM users WHERE lower(email)=? AND role IN ('brand','influencer') AND suspended_at=0")
      .get(email) as { id: number; email: string } | undefined;
    const config = emailConfig();
    const token = db.transaction(() => {
      db.prepare("DELETE FROM password_reset_tokens WHERE expires_at<=?").run(now);
      db.prepare("DELETE FROM password_reset_throttle WHERE requested_at<?").run(
        now - 86400_000,
      );
      db.prepare("DELETE FROM password_reset_mail_attempts WHERE created_at<?").run(
        now - 86400_000,
      );
      const recent = db
        .prepare("SELECT requested_at FROM password_reset_throttle WHERE email_hash=?")
        .get(emailHash) as { requested_at: number } | undefined;
      if (recent && recent.requested_at > now - 10 * 60_000) return "";
      db.prepare(
        "INSERT INTO password_reset_throttle(email_hash,requested_at) VALUES(?,?) ON CONFLICT(email_hash) DO UPDATE SET requested_at=excluded.requested_at",
      ).run(emailHash, now);
      if (!user || !config.configured) return "";
      const attempts = db
        .prepare(
          "SELECT (SELECT COUNT(*) FROM email_attempts WHERE created_at>?) + (SELECT COUNT(*) FROM password_reset_mail_attempts WHERE created_at>?) AS n",
        )
        .get(now - 86400_000, now - 86400_000) as { n: number };
      if (attempts.n >= config.dailyLimit) return "";
      const raw = randomBytes(32).toString("hex");
      db.prepare(
        "INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at",
      ).run(user.id, digest(raw), now + 30 * 60_000);
      db.prepare("INSERT INTO password_reset_mail_attempts(created_at) VALUES(?)").run(
        now,
      );
      return raw;
    })();
    if (token && user) {
      try {
        await sendPasswordResetEmail(user.email, token, process.env, mailFetch);
      } catch {
        db.prepare("DELETE FROM password_reset_tokens WHERE user_id=? AND token_hash=?")
          .run(user.id, digest(token));
        db.prepare("DELETE FROM password_reset_throttle WHERE email_hash=? AND requested_at=?")
          .run(emailHash, now);
      }
    }
    return c.json({ success: true });
  });
  app.post("/api/password-reset/confirm", async (c) => {
    const payload = await c.req.json().catch(() => null);
    const token = payload?.token,
      password = payload?.new_password;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
      return c.json({ error: "재설정 링크가 유효하지 않습니다." }, 400);
    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128 ||
      password !== payload.confirm_password
    )
      return c.json(
        { error: "새 비밀번호는 12~128자로 입력하고 확인 값과 일치해야 합니다." },
        400,
      );
    const now = Date.now();
    const changed = db.transaction(() => {
      const row = db
        .prepare(
          "SELECT t.user_id,u.email,u.username FROM password_reset_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.expires_at>? AND u.role IN ('brand','influencer')",
        )
        .get(digest(token), now) as
        | { user_id: number; email: string; username: string | null }
        | undefined;
      if (!row) return false;
      db.prepare("UPDATE users SET password_hash=?,must_change_password=0 WHERE id=?")
        .run(hashPassword(password), row.user_id);
      db.prepare("DELETE FROM password_reset_tokens WHERE user_id=?").run(row.user_id);
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(row.user_id);
      for (const key of [row.email, row.username, `login:${row.user_id}`, `account:${row.user_id}`])
        if (key) db.prepare("DELETE FROM login_attempts WHERE email=?").run(key);
      return true;
    })();
    if (!changed)
      return c.json({ error: "링크가 만료되었거나 이미 사용되었습니다. 다시 요청해 주세요." }, 400);
    deleteCookie(c, cookie, { path: "/", secure: production });
    return c.json({ success: true });
  });
  app.post("/api/logout", (c) => {
    const token = getCookie(c, cookie);
    if (token)
      db.prepare("DELETE FROM sessions WHERE token_hash=?").run(digest(token));
    deleteCookie(c, cookie, { path: "/", secure: production });
    return c.json({ success: true });
  });
  for (const role of roles)
    app.get(`/api/${role}/overview`, (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "로그인이 필요합니다." }, 401);
      if (user.role !== role)
        return c.json({ error: "접근 권한이 없습니다." }, 403);
      return c.json({
        role,
        ...(role === "admin"
          ? {
              users: db
                .prepare(
                  "SELECT role, COUNT(*) AS count FROM users GROUP BY role",
                )
                .all(),
            }
          : {}),
      });
    });
  registerWorkflow(app, db);
  registerLiveDesk(app, db);
  registerLiveCatalog(app, db);
  registerLiveCommerce(app, db);
  registerLiveFlowDemo(app);
  registerLiveContracts(app, db);
  registerLiveSamples(app, db);
  app.onError((error, c) => {
    console.error("Request failed:", error.message);
    return c.json({ error: "요청을 처리하지 못했습니다." }, 500);
  });
  return app;
}
