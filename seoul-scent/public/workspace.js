(() => {
  const { t, html } = window.ScentI18n;
  const root = document.querySelector("#workspace");
  if (!root) return;
  const role = document.body.dataset.role;
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const labels = {
    applied: t("지원 완료"),
    rejected: t("반려"),
    not_selected: t("미선정"),
    withdrawn: t("지원 취소"),
    selected: t("선정됨"),
    confirmation_expired: t("확인 기한 경과"),
    shipping: t("배송 중"),
    draft_submitted: t("초안 검수 대기"),
    revision_requested: t("수정 요청 중"),
    draft_approved: t("초안 승인 · 업로드 대기"),
    final_submitted: t("최종 제출 완료"),
    completed: t("완료"),
    no_show: t("노쇼 · 페널티"),
    recruiting: t("모집 중"),
    scheduled: t("모집 예정"),
    draft: t("비공개 초안"),
    closed: t("모집 마감"),
  };
  const date = (n) =>
    new Intl.DateTimeFormat(
      window.ScentI18n.lang === "en" ? "en-US" : "ko-KR",
      {
        timeZone: "Asia/Seoul",
        dateStyle: "medium",
      },
    ).format(new Date(n));
  const datetime = (n) =>
    new Intl.DateTimeFormat(
      window.ScentI18n.lang === "en" ? "en-US" : "ko-KR",
      {
        timeZone: "Asia/Seoul",
        dateStyle: "medium",
        timeStyle: "short",
      },
    ).format(new Date(n));
  const tierName = (tier, count, approved = 0) =>
    count === 0 && !approved
      ? t("일반")
      : [t("브론즈"), t("실버"), t("골드"), t("플래티넘")][tier] || t("일반");
  let gradeRules = { silver: 10, gold: 50, platinum: 100 };
  let infoIndex = 0;
  const gradeInfo = () => {
    const id = "grade-help-" + ++infoIndex;
    return `<span class="info-wrap"><button class="info-icon" type="button" aria-label="${t("등급 기준 안내")}" aria-describedby="${id}" popovertarget="${id}">i</button><span id="${id}" class="info-tooltip" popover role="tooltip">${t("브론즈: 홍보 승인 또는 완료 1회")}. ${t("실버")} ${gradeRules.silver} · ${t("골드")} ${gradeRules.gold} · ${t("플래티넘")} ${gradeRules.platinum}${t("회 이상")}. ${t("동일 프로젝트는 1회로 계산하며 홍보 인증은 횟수에 포함하지 않습니다.")}</span></span>`;
  };
  const participationInfo = () => {
    const id = "participation-help-" + ++infoIndex;
    return `<span class="info-wrap"><button class="info-icon" type="button" aria-label="${t("참여 횟수 안내")}" aria-describedby="${id}" popovertarget="${id}">i</button><span id="${id}" class="info-tooltip" popover role="tooltip">${t("완료 횟수에는 기존 프로젝트 이력이 포함됩니다. 진행 중은 선정 후 아직 완료하지 않은 캠페인입니다. 지원만 한 캠페인과 홍보 인증은 제외합니다.")}</span></span>`;
  };
  const badge = (s) =>
    `<span class="status status-${esc(s)}">${labels[s] || esc(s)}</span>`;
  const applicationBadge = (a) =>
    badge(a.status === "applied" && a.selection_finalized_at ? "not_selected" : a.status === "rejected" && a.withdrawn_at ? "withdrawn" : a.status === "selected" && !a.participation_confirmed_at && a.participation_due > 0 && Date.now() >= a.participation_due ? "confirmation_expired" : a.status);
  const hasCampaignGuide = (a) =>
    !["applied", "rejected", "no_show"].includes(a.status) &&
    !a.campaign_deleted_at;
  const money = (n) =>
    Number(n).toLocaleString(
      window.ScentI18n.lang === "en" ? "en-US" : "ko-KR",
    );
  const link = (url, label) =>
    `<a class="text-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
  const socialAccountLink = (value) => {
    if (!value) return "—";
    try {
      const url = new URL(value);
      if (!["https:", "http:"].includes(url.protocol)) return "—";
      const host = url.hostname.replace(/^www\./, "").toLowerCase();
      const account = decodeURIComponent(
        url.pathname.split("/").filter(Boolean)[0] || "",
      );
      const label =
        host === "instagram.com"
          ? `Instagram ${account ? `@${account}` : ""}`
          : host === "tiktok.com"
            ? `TikTok ${account || ""}`
            : host === "xiaohongshu.com" || host === "xhslink.cn"
              ? t("샤오홍슈 프로필")
              : host === "youtube.com" || host === "youtu.be"
                ? `YouTube ${account || ""}`
                : `${host}${url.pathname.replace(/\/$/, "")}`;
      return `<a class="text-link" href="${esc(url.href)}" title="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(label.trim())} ↗</a>`;
    } catch {
      return "—";
    }
  };
  const input = (name, label, type = "text", attrs = "", value = "") =>
    `<label>${label}<input name="${name}" type="${type}" ${attrs} value="${esc(value)}"></label>`;
  const addressLookupFields = (postal, address, detail) => {
    const overseas = !!(postal || address) && (!/^\d{5}$/.test(postal || "") || !/[가-힣]/.test(address || ""));
    return `<fieldset class="address-region" data-address-mode><legend>${t("배송 국가")}</legend><label><input type="radio" name="shipping_region" value="domestic" ${overseas ? "" : "checked"}>${t("국내 주소")}</label><label><input type="radio" name="shipping_region" value="overseas" ${overseas ? "checked" : ""}>${t("해외 주소")}</label></fieldset><div data-address-domestic><div class="address-lookup-row">${input("postal_code", t("우편번호"), "text", 'required readonly maxlength="5" inputmode="numeric"', overseas ? "" : postal)}<button class="secondary" type="button" data-address-search>${t("주소 검색")}</button></div>${input("address", t("주소"), "text", 'required readonly maxlength="200"', overseas ? "" : address)}${input("address_detail", t("상세주소 (동·호수 등)"), "text", 'maxlength="150"', overseas ? "" : detail)}<p class="note left">${t("주소 검색에서 한국어 주소와 우편번호를 선택한 뒤 상세주소를 한글과 숫자로 입력해 주세요.")}</p></div><div data-address-overseas hidden>${input("postal_code", t("우편번호"), "text", 'required minlength="3" maxlength="12" autocomplete="postal-code"', overseas ? postal : "")}${input("address", t("국가를 포함한 전체 주소"), "text", 'required minlength="5" maxlength="200" autocomplete="street-address"', overseas ? address : "")}${input("address_detail", t("상세주소 (선택)"), "text", 'maxlength="150"', overseas ? detail : "")}</div>`;
  };
  const syncAddressMode = (form) => {
    const mode = form.querySelector('[name="shipping_region"]:checked')?.value;
    if (!mode) return;
    const overseas = mode === "overseas";
    const domesticFields = form.querySelector("[data-address-domestic]");
    domesticFields.hidden = overseas;
    domesticFields.querySelectorAll("input,button").forEach((field) => field.disabled = overseas);
    const overseasFields = form.querySelector("[data-address-overseas]");
    overseasFields.hidden = !overseas;
    overseasFields.querySelectorAll("input").forEach((field) => field.disabled = !overseas);
  };
  let postcodeScriptPromise;
  const loadPostcodeScript = () => {
    if (window.daum?.Postcode) return Promise.resolve();
    if (!postcodeScriptPromise)
      postcodeScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
        script.onload = () => {
          if (window.daum?.Postcode) resolve();
          else {
            script.remove();
            postcodeScriptPromise = null;
            reject(new Error("Postcode unavailable"));
          }
        };
        script.onerror = () => {
          script.remove();
          postcodeScriptPromise = null;
          reject(new Error("Postcode unavailable"));
        };
        document.head.append(script);
      });
    return postcodeScriptPromise;
  };
  async function openAddressLookup(button) {
    const form = button.closest("form");
    if (!form) return;
    const dialog = document.createElement("dialog");
    dialog.className = "postcode-dialog";
    dialog.innerHTML = `<div class="postcode-heading"><h2>${t("우편번호·주소 검색")}</h2><button type="button" class="secondary" data-postcode-close>${t("닫기")}</button></div><div class="postcode-frame"><p class="muted">${t("주소 검색을 불러오는 중입니다.")}</p></div>`;
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.querySelector("[data-postcode-close]").onclick = () => dialog.close();
    dialog.showModal();
    try {
      await loadPostcodeScript();
      if (!dialog.open) return;
      new window.daum.Postcode({
        oncomplete(data) {
          form.querySelector('[name="postal_code"]').value = data.zonecode;
          form.querySelector('[name="address"]').value = data.address || data.roadAddress || data.jibunAddress;
          const detail = form.querySelector('[name="address_detail"]');
          detail.value = "";
          dialog.close();
          detail.focus();
          requestAnimationFrame(() => detail.scrollIntoView({ block: "center", behavior: "smooth" }));
        },
      }).embed(dialog.querySelector(".postcode-frame"));
    } catch {
      dialog.close();
      throw new Error(t("주소 검색을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요."));
    }
  }
  const textarea = (name, label, attrs = "", value = "") =>
    `<label>${label}<textarea name="${name}" ${attrs}>${esc(value)}</textarea></label>`;
  const error = '<p class="form-error" role="alert" hidden></p>';
  const submit = (label) =>
    `${error}<button class="primary" type="submit">${label} <span>→</span></button>`;
  const empty = (heading, message) =>
    `<div class="empty"><div class="empty-icon">◇</div><h3>${heading}</h3><p>${message}</p></div>`;
  const heading = (title, description, cta = "") =>
    `<div class="page-heading"><div><p class="eyebrow">SEOUL SCENT WORKSPACE</p><h1>${title}</h1><p class="muted">${description}</p></div>${cta}</div>`;
  const englishRequests = new Map();
  async function englishCopy(row, campaignId, summary = true) {
    if (!campaignId) return row;
    const key = JSON.stringify([
      campaignId,
      summary,
      row.title,
      row.product,
      row.description,
      row.guidelines,
    ]);
    if (!englishRequests.has(key))
      englishRequests.set(
        key,
        fetch(
          `/api/work/campaigns/${campaignId}/english${summary ? "?scope=summary" : ""}`,
        ).then(async (r) => {
          if (!r.ok) throw new Error("Translation unavailable");
          return r.json();
        }),
      );
    try {
      const data = await englishRequests.get(key);
      return {
        ...row,
        ...data.translated,
        _original: row,
        _translationUnavailable: data.unavailable.length > 0,
      };
    } catch {
      englishRequests.delete(key);
      return { ...row, _translationUnavailable: true };
    }
  }
  async function englishRows(rows, campaignList = false) {
    const result = [];
    for (const row of rows)
      result.push(
        await englishCopy(row, campaignList ? row.id : row.campaign_id),
      );
    return result;
  }
  async function api(path, method = "GET", body) {
    const response = await fetch(
      path.startsWith("/api/") ? path : "/api/work" + path,
      {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401) location.assign("/login");
      if (data.redirect === "/account") location.assign("/account");
      throw new Error(t(data.error) || t("요청을 처리하지 못했습니다."));
    }
    if (window.ScentI18n.lang === "en" && method === "GET") {
      if (data.campaign)
        data.campaign = await englishCopy(
          data.campaign,
          data.campaign.id,
          false,
        );
      if (data.application)
        data.application = await englishCopy(
          data.application,
          data.application.campaign_id,
        );
      if (data.campaigns)
        data.campaigns = await englishRows(data.campaigns, true);
      if (data.applications)
        data.applications = await englishRows(data.applications);
    }
    return data;
  }
  function toast(message) {
    const node = document.querySelector("#toast");
    node.textContent = message;
    node.hidden = false;
    setTimeout(() => (node.hidden = true), 4000);
  }
  function confirmAction(message) {
    return new Promise((resolve) => {
      const dialog = document.querySelector("#confirm-dialog");
      document.querySelector("#confirm-message").textContent = message;
      dialog.showModal();
      const close = (answer) => {
        dialog.close();
        dialog.oncancel = null;
        resolve(answer);
      };
      document.querySelector("#confirm-accept").onclick = () => close(true);
      document.querySelector("#confirm-cancel").onclick = () => close(false);
      dialog.oncancel = (e) => {
        e.preventDefault();
        close(false);
      };
    });
  }
  const campaignStatus = (c) =>
    c.is_draft
      ? "draft"
      : c.status === "recruiting" && c.recruit_start > Date.now()
        ? "scheduled"
        : c.status;
  const today = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  function linkedText(value) {
    const raw = String(value ?? "");
    let output = "",
      offset = 0;
    for (const match of raw.matchAll(/https?:\/\/[^\s<>"']+/g)) {
      output += esc(raw.slice(offset, match.index));
      const address = match[0].replace(/[).,!?:;]+$/, "");
      try {
        const url = new URL(address);
        output +=
          url.username || url.password ? esc(address) : link(url.href, address);
      } catch {
        output += esc(address);
      }
      output += esc(match[0].slice(address.length));
      offset = match.index + match[0].length;
    }
    return output + esc(raw.slice(offset));
  }
  const campaignCard = (c, selectable = false) =>
    html`<article class="campaign-card">
      <div class="card-top">
        <div class="campaign-card-status">${selectable ? `<label class="draft-select"><input type="checkbox" data-draft-id="${c.id}" aria-label="${esc(c.title)} ${window.ScentI18n.lang === "en" ? "Select draft" : "초안 선택"}"></label>` : ""}${badge(campaignStatus(c))}</div><span class="muted"
          >${esc(c.brand_name)}</span
        >
      </div>
      <div class="campaign-card-intro">
        <div>
          <a href="/campaigns/${c.id}"><h3>${esc(c.title)}</h3></a>
          <p class="product">${esc(c.product)}</p>
          <p class="muted clamp">${esc(c.description)}</p>
        </div>
        ${c.thumbnail_id ? `<a class="campaign-card-thumbnail" href="/campaigns/${c.id}" aria-label="${esc(c.title)} ${t("상세 보기 →")}"><img src="/api/work/campaigns/${c.id}/images/${c.thumbnail_id}" alt="${esc(c.title)}" loading="lazy" decoding="async"></a>` : ""}
      </div>
      <div class="campaign-meta">
        <span
          >${c.pay_type === "paid" ? html`${money(c.compensation)}원` : t("제품 제공")}</span
        ><span>모집 ${c.capacity}명</span>
      </div>
      <div class="card-bottom">
        <span>모집 ${esc(c.recruit_start_date)} ~ ${esc(c.recruit_date)}</span
        ><a class="text-link" href="/campaigns/${c.id}">${role === "admin" && c.is_draft ? t("초안 검토·게시 →") : t("상세 보기 →")}</a>
      </div>
      ${role !== "influencer" ? html`<p class="small muted">지원 ${c.applicant_count} · 선정 ${c.selected_count} · 완료 ${c.completed_count}</p>` : ""}
      ${["admin", "brand"].includes(role) ? `<div class="button-row"><button class="secondary" data-duplicate-campaign="${c.id}">${t("캠페인 복제")}</button></div>` : ""}
      ${role === "admin" ? `<div class="button-row"><a class="secondary" href="/campaigns/${c.id}#capacity-editor">${t("정원 편집")}</a><button class="secondary" data-delete-campaign="${c.id}">${t("캠페인 삭제")}</button></div>` : ""}
    </article>`;
  const liveHostCard = (bronzeVerified = true) => {
    const en = window.ScentI18n.lang === "en";
    const gate = bronzeVerified ? "" : ' data-live-host-apply="1"';
    return `<article class="campaign-card live-host-card">
      <div class="card-top"><span class="status status-recruiting">${en ? "Always open" : "상시 모집"}</span><span class="muted">SEOUL SCENT</span></div>
      <div class="campaign-card-intro"><div><a href="/live/apply"${gate}><h3>${en ? "Live Commerce Creator / Host Open Call" : "라이브커머스 크리에이터(호스트) 모집"}</h3></a>
        <p class="product">${en ? "K-beauty, fashion and food live commerce hosts" : "K-뷰티·패션·푸드 라이브 호스트"}</p>
        <p class="muted clamp">${en ? "Start streaming from home and expand your product lineup as sales grow. Selected applicants receive the next steps by email." : "자택에서 방송을 시작하고, 판매 성과에 따라 제품 구성을 확대합니다. 선정자에게 후속 절차를 이메일로 안내합니다."}</p></div>
        <a class="campaign-card-thumbnail" href="/live/apply"${gate} aria-label="${en ? "Apply to be a host" : "호스트 지원하기"}"><img src="/assets/live-host-recruitment.svg" alt="" loading="eager"></a></div>
      <div class="live-host-highlights">
        <p><strong>${en ? "Broadcast" : "방송 조건"}</strong><span>${en ? "3+ sessions per week · 3+ hours each" : "주 3회 이상 · 회당 3시간 이상"}</span></p>
        <p><strong>${en ? "Process" : "진행 절차"}</strong><span>${en ? "Apply → review → selected host details" : "지원 → 검토 → 선정자 정보 입력"}</span></p>
      </div>
      <div class="campaign-meta"><span>${en ? "15–30% sales share" : "판매 수익쉐어 15~30%"}</span><span>${en ? "No base pay" : "고정급여 없음"}</span></div>
      <div class="card-bottom"><span>${en ? "Applications open year-round" : "상시 모집 · 초기 제품 20종"}</span><a class="text-link" href="/live/apply"${gate}>${en ? "Apply now" : "지원하기"} →</a></div>
      ${bronzeVerified ? "" : `<p class="live-host-gate-warning" data-live-host-notice role="status" tabindex="-1" hidden>${en ? "Please get approved for Bronze tier before applying." : "브론즈 등급으로 승인받고 지원해 주세요."} <a href="/profile">${en ? "Get verified" : "브론즈 인증하기"} →</a></p>`}
    </article>`;
  };
  const applicationCard = (a) =>
    html`<article class="campaign-card">
      <div class="card-top">
        ${applicationBadge(a)}${a.best ? '<span class="best">★ Best</span>' : ""}
      </div>
      <h3>${esc(a.title)}</h3>
      <p class="muted">${esc(a.brand_name)} · ${esc(a.product)}</p>
      <p class="small muted">
        ${a.review_required ? html`초안 ${esc(a.draft_date)} · ` : t("초안 검수 없음 · ")}최종
        ${esc(a.final_date)}
      </p>
      ${a.feedback ? `<p class="feedback-excerpt">${esc(a.feedback)}</p>` : ""}<a
        class="primary link-button"
        href="/applications/${a.id}"
        >${a.status === "selected" && a.participation_due > 0 && Date.now() >= a.participation_due ? a.participation_confirmed_at ? t("진행 상황 보기") : t("기한 경과 · 상세 보기") : ({ selected: !a.review_required && a.participation_confirmed_at ? t("최종 URL 제출하기") : t("배송지 등록·확인"), shipping: a.review_required ? t("초안 제출하기") : t("최종 URL 제출하기"), draft_submitted: a.review_required ? t("진행 상황 보기") : t("최종 URL 제출하기"), revision_requested: a.review_required ? t("수정 반영하기") : t("최종 URL 제출하기"), draft_approved: t("최종 URL 제출하기") }[a.status] || t("진행 상황 보기"))}
        →</a
      >
      ${hasCampaignGuide(a) ? `<a class="application-guide-link" href="/campaigns/${a.campaign_id}">${t("캠페인 가이드 보기")} ↗</a>` : ""}
    </article>`;
  function applicationSections(applications, preview = false) {
    const groups = [
      [
        "지원 완료",
        applications.filter((a) => (a.status === "applied" && !a.selection_finalized_at) || a.status === "rejected"),
      ],
      [
        "선정",
        applications.filter((a) => !["applied", "rejected"].includes(a.status)),
      ],
      [
        "미선정",
        applications.filter((a) => a.status === "applied" && a.selection_finalized_at),
      ],
    ];
    return groups
      .map(
        ([title, items], index) =>
          `<div class="section-heading application-group-heading"><h3>${t(title)} <span class="muted">${items.length}</span></h3></div>` +
          (items.length
            ? `<section class="campaign-grid">${(preview ? items.slice(0, 4) : items).map(applicationCard).join("")}</section>`
            : `<p class="muted">${t(index === 0 ? "선정 대기 중인 지원이 없습니다." : "아직 선정된 캠페인이 없습니다.")}</p>`),
      )
      .join("");
  }
  const kpi = (label, value) =>
    `<article class="kpi"><span>${label}</span><strong>${value}</strong></article>`;
  let announcementRows = [];
  function announcementEditor(row = {}) {
    return `<section class="panel" id="announcement-editor"><h2>${t(row.id ? "공지 수정" : "공지 작성")}</h2><form data-task="announcement-save" data-id="${row.id || ''}">${input("title", t("제목"), "text", 'required maxlength="180"', row.title_ko || row.title || '')}${textarea("body", t("내용"), 'required minlength="10" maxlength="12000" rows="16"', row.body_ko || row.body || '')}<p class="note left">${t("한국어로 작성하면 영어 화면에서 자동 번역됩니다. 영어 문구를 직접 입력할 수도 있습니다.")}</p><details><summary>${t("영어 문구 직접 입력 (선택)")}</summary>${input("title_en", t("영어 제목"), "text", 'maxlength="400"', row.title_en || '')}${textarea("body_en", t("영어 내용"), 'maxlength="20000" rows="12"', row.body_en || '')}</details>${submit(t(row.id ? "수정 저장" : "공지 게시"))}</form></section>`;
  }
  async function creatorAnnouncement() {
    const { announcements } = await api(`/announcements?lang=${window.ScentI18n.lang}`);
    announcementRows = announcements;
    root.innerHTML = heading(t("공지사항"), t("캠페인과 크리에이터 활동 안내를 확인하세요.")) +
      (role === 'admin' ? `<div class="button-row"><button class="primary" data-new-announcement>${t("공지 작성")}</button></div><div id="announcement-editor-container"></div>` : '') +
      announcements.map(row => `<article class="panel creator-announcement"><h2>${esc(row.title)}</h2><p class="small muted">${datetime(row.created_at)}</p>${row.translation_unavailable ? `<p class="notice">${t("영어 번역을 불러오지 못한 내용은 원문으로 표시됩니다.")}</p>` : ''}<div class="announcement-body">${row.body.split(/\n\s*\n/).map(paragraph => /^(💬|✨|🎥)/u.test(paragraph) ? `<h3>${esc(paragraph)}</h3>` : `<p class="preline">${linkedText(paragraph)}</p>`).join('')}</div>${role === 'admin' ? `<button class="secondary" data-edit-announcement="${row.id}">${t("공지 수정")}</button>` : ''}</article>`).join('');
  }
  async function dashboard() {
    const me = await (await fetch("/api/me")).json(),
      { campaigns } = await api("/campaigns");
    let main = "",
      stats = "";
    if (role === "influencer") {
      const [{ applications }, { profile }] = await Promise.all([
        api("/applications"),
        api("/profile"),
      ]);
      stats = kpi(t("신청·진행 중 / 한도"), `${profile.application_quota.used} / ${profile.application_quota.limit === null ? t("무제한") : profile.application_quota.limit}`) +
        kpi(
          t("진행 중"),
          applications.filter(
            (a) =>
              a.status !== "applied" &&
              !["completed", "rejected", "no_show"].includes(a.status),
          ).length,
        ) +
        kpi(t("누적 완료"), profile.completed_count) +
        kpi(
          t("현재 등급") + gradeInfo(),
          tierName(
            profile.tier,
            profile.completed_count,
            profile.onboarding_approved,
          ),
        ) +
        kpi(t("노쇼 이력"), profile.no_show_count);
      main = `<section class="panel creator-notice-banner"><h2>${t("공지사항")}</h2><p>${t("오픈채팅방 입장, 캠페인 신청과 라이브커머스 호스트 모집 안내를 확인하세요.")}</p><a class="text-link" href="/announcements">${t("공지 확인하기 →")}</a></section>` + html`${profile.blacklisted ? t('<div class="warning">누적 노쇼로 신규 캠페인 지원이 영구 제한되어 있습니다.</div>') : profile.blocked_until > Date.now() ? html`<div class="warning">${date(profile.blocked_until)}까지 신규 지원이 제한됩니다.</div>` : ""}${!profile.campaign_eligible ? t('<div class="notice">브론즈 홍보 인증을 완료하고 캠페인에 지원하세요. <a href="/profile">홍보 인증하기 →</a></div>') : ""}${!profile.complete ? t('<div class="notice">캠페인 지원 전에 SNS 계정과 팔로워 정보를 등록해 주세요. <a href="/profile">프로필 완성하기 →</a></div>') : ""}
        <div class="section-heading">
          <h2>내 캠페인</h2>
          <a href="/applications">전체 보기 →</a>
        </div>
        ${applications.length ? applicationSections(applications, true) : empty(t("아직 참여 중인 캠페인이 없어요"), t("관심 있는 캠페인을 찾아 첫 협업을 시작해 보세요."))}
        <div class="section-heading">
          <h2>모집 중인 캠페인</h2>
          <a href="/campaigns">전체 보기 →</a>
        </div>
        <section class="campaign-grid">
          ${campaigns
            .filter((c) => campaignStatus(c) === "recruiting")
            .slice(0, 4)
            .map(campaignCard)
            .join("")}
        </section>`;
    } else {
      stats =
        kpi(t("전체 캠페인"), campaigns.length) +
        kpi(
          t("모집 중"),
          campaigns.filter((c) => campaignStatus(c) === "recruiting").length,
        ) +
        kpi(
          t("지원자"),
          campaigns.reduce((n, c) => n + c.applicant_count, 0),
        ) +
        kpi(
          t("완료 활동"),
          campaigns.reduce((n, c) => n + c.completed_count, 0),
        );
      main = html`<div class="section-heading">
          <h2>${role === "admin" ? t("전체 캠페인") : t("내 캠페인")}</h2>
          <a href="/campaigns">전체 보기 →</a>
        </div>
        ${campaigns.length ? `<section class="campaign-grid">${campaigns.slice(0, 4).map(campaignCard).join("")}</section>` : empty(t("첫 캠페인을 준비해 보세요"), t("제품과 가이드라인을 등록하면 인플루언서 모집을 시작할 수 있습니다."))}`;
      if (role === "admin") {
        const drafts = campaigns.filter((c) => c.is_draft);
        main = `<div class="section-heading"><div><h2>${t("게시 대기 초안")} <span class="muted">${drafts.length}</span></h2><p class="muted">${t("브랜드가 임시저장한 캠페인을 검토하고 게시할 수 있습니다.")}</p></div><a class="secondary" href="/campaigns?status=draft">${t("초안 전체 보기 →")}</a></div>${drafts.length ? `<section class="campaign-grid">${drafts.slice(0, 4).map(campaignCard).join("")}</section>` : `<p class="muted">${t("검토할 비공개 초안이 없습니다.")}</p>`}${main}`;
        const mail = await api("/admin/email");
        const emailStates = {
          pending: t("발송 대기"),
          sending: t("발송 중"),
          sent: t("서비스 접수 완료"),
          failed: t("발송 실패"),
        };
        main += `<section class="panel"><h2>${t("선정 안내 메일")}</h2><p>${esc(mail.provider)} · ${mail.configured ? t("연결 설정 완료") : t("메일 연결 설정 필요")}</p><p>${t("최근 24시간 발송 시도 한도")}: ${esc(mail.daily_limit)}</p><p class="note left">${t("서비스 접수 완료는 받은편지함 도착을 보장하지 않습니다.")}</p>${mail.messages.length ? `<div class="table-wrap"><table><thead><tr><th>${t("이메일")}</th><th>${t("상태")}</th><th>${t("시도 횟수")}</th><th>${t("작업")}</th></tr></thead><tbody>${mail.messages.map((m) => `<tr><td>${esc(m.recipient)}</td><td>${emailStates[m.status] || esc(m.status)}<small>${esc(m.last_error)}</small></td><td>${m.attempts}</td><td>${m.status === "failed" && !m.event_key?.startsWith("brand_shipping_ready:") ? `<button class="secondary" data-email-retry="${m.id}">${t("다시 시도")}</button>` : "—"}</td></tr>`).join("")}</tbody></table></div>` : `<p>${t("새로운 선정부터 메일 발송 기록이 표시됩니다.")}</p>`}</section>`;
        const { alerts } = await api("/admin/alerts");
        main += html`<div class="section-heading">
            <h2>마감 임박 · 노쇼</h2>
          </div>
          ${
            alerts.length
              ? `<section class="panel">${alerts
                  .map(
                    (a) =>
                      html`<div class="alert-row">
                        <div>
                          ${badge(a.status)} <strong>${esc(a.name)}</strong>
                          <p>${esc(a.title)}</p>
                        </div>
                        <a class="text-link" href="/applications/${a.id}"
                          >내역 보기 →</a
                        >
                      </div>`,
                  )
                  .join("")}</section>`
              : empty(
                  t("확인할 알림이 없습니다"),
                  t("현재 마감 임박 또는 노쇼 참여자가 없습니다."),
                )
          }`;
      }
    }
    root.innerHTML =
      heading(
        html`${esc(me.user.name)}님, 안녕하세요`,
        t("오늘의 협업 현황을 확인하세요."),
        role === "brand" || role === "admin"
          ? t(
              '<a class="primary link-button" href="/campaigns/new">+ 캠페인 만들기</a>',
            )
          : "",
      ) +
      `<section class="kpi-grid">${stats}</section>` +
      main;
  }
  async function campaigns() {
    const { campaigns } = await api("/campaigns");
    const profile = role === "influencer" ? (await api("/profile")).profile : null;
    const bronzeVerified = !profile || profile.completed_count > 0 || profile.onboarding_approved === 1;
    const selectedDrafts = new Set();
    const en = window.ScentI18n.lang === "en";
    const otherCampaigns = role === "brand"
      ? (await api("/brand/campaigns-overview")).campaigns
      : [];
    const drafts = role === "admin" ? campaigns.filter((c) => c.is_draft) : [];
    root.innerHTML =
      heading(
        role === "influencer" ? t("나에게 맞는 캠페인") : t("캠페인 관리"),
        t("브랜드와 크리에이터의 새로운 협업을 시작하세요."),
        role === "brand" || role === "admin"
          ? t(
              '<a class="primary link-button" href="/campaigns/new">+ 캠페인 만들기</a>',
            )
          : "",
      ) +
      (role === "admin" && drafts.length
        ? `<div class="notice">${t("게시 대기 초안")} ${drafts.length}${t("건")} · ${t("초안을 열어 내용·사진·일정을 확인한 뒤 게시해 주세요.")}</div>`
        : "") +
      t(
        `<div class="toolbar"><input id="campaign-search" placeholder="캠페인·브랜드 검색" aria-label="캠페인 검색"><select id="campaign-status" aria-label="캠페인 상태"><option value="">전체 상태</option><option value="draft">비공개 초안</option><option value="scheduled">모집 예정</option><option value="recruiting">모집 중</option><option value="closed">모집 마감</option><option value="completed">완료</option></select></div><div id="campaign-results"></div>`,
      );
    if (role === "admin" && new URLSearchParams(location.search).get("status") === "draft")
      document.querySelector("#campaign-status").value = "draft";
    const statusLabels = {
      "": t("전체 상태"),
      draft: t("비공개 초안"),
      scheduled: t("모집 예정"),
      recruiting: t("모집 중"),
      closed: t("모집 마감"),
      completed: t("완료"),
    };
    const render = () => {
      const search = document
          .querySelector("#campaign-search")
          .value.toLowerCase(),
        status = document.querySelector("#campaign-status").value;
      const matching = campaigns.filter((c) =>
        (c.title + " " + c.brand_name).toLowerCase().includes(search),
      );
      const counts = { "": matching.length };
      for (const campaign of matching) {
        const currentStatus = campaignStatus(campaign);
        counts[currentStatus] = (counts[currentStatus] || 0) + 1;
      }
      const hostMatches = role !== "brand" && (!search || "서울센트 라이브커머스 크리에이터 호스트 상시 모집 seoul scent live commerce host".includes(search));
      if (hostMatches) { counts[""]++; counts.recruiting = (counts.recruiting || 0) + 1; }
      for (const option of document.querySelector("#campaign-status").options)
        option.textContent = `${statusLabels[option.value]} (${counts[option.value] || 0})`;
      const filtered = status
        ? matching.filter((c) => campaignStatus(c) === status)
        : matching;
      const order = role === "influencer"
        ? ["recruiting", "scheduled", "closed", "completed"]
        : ["recruiting", "scheduled", "closed", "completed", "draft"];
      const showHost = hostMatches && (!status || status === "recruiting");
      document.querySelector("#campaign-results").innerHTML = filtered.length || showHost
        ? order.map((group) => {
            const items = filtered.filter((c) => campaignStatus(c) === group);
            const pinned = group === "recruiting" && showHost;
            if (!items.length && !pinned) return "";
            if (group === "scheduled") items.sort((a, b) => a.recruit_start - b.recruit_start);
            if (group === "recruiting")
              items.sort((a, b) => (b.published_at || 0) - (a.published_at || 0) || b.id - a.id);
            const draftActions = role === "admin" && group === "draft"
              ? `<div class="draft-bulk-actions"><label><input type="checkbox" data-draft-select-all> ${en ? "Select all shown" : "보이는 초안 전체 선택"}</label><button class="secondary draft-bulk-delete" type="button" data-bulk-delete-drafts disabled>${en ? "Delete selected" : "선택 삭제"} (<span data-draft-count>0</span>)</button></div>`
              : "";
            return `<div class="section-heading"><h2>${statusLabels[group]} <span class="muted">${items.length + (pinned ? 1 : 0)}</span></h2>${draftActions}</div><section class="campaign-grid">${pinned ? liveHostCard(bronzeVerified) : ""}${items.map((c) => campaignCard(c, role === "admin" && group === "draft")).join("")}</section>`;
          }).join("")
        : empty(
            t("캠페인이 없습니다"),
            t("검색 조건을 바꾸거나 새로운 캠페인을 등록해 주세요."),
          );
      for (const checkbox of document.querySelectorAll("[data-draft-id]"))
        checkbox.checked = selectedDrafts.has(Number(checkbox.dataset.draftId));
      updateDraftControls();
    };
    const updateDraftControls = () => {
      const visible = [...document.querySelectorAll("[data-draft-id]")];
      const count = document.querySelector("[data-draft-count]");
      const deleteButton = document.querySelector("[data-bulk-delete-drafts]");
      const selectAll = document.querySelector("[data-draft-select-all]");
      if (!count || !deleteButton || !selectAll) return;
      count.textContent = String(selectedDrafts.size);
      deleteButton.disabled = selectedDrafts.size === 0;
      selectAll.checked = visible.length > 0 && visible.every((checkbox) => checkbox.checked);
      selectAll.indeterminate = visible.some((checkbox) => checkbox.checked) && !selectAll.checked;
    };
    const results = document.querySelector("#campaign-results");
    results.addEventListener("click", (event) => {
      const link = event.target.closest("[data-live-host-apply]");
      if (!link) return;
      event.preventDefault();
      const notice = results.querySelector("[data-live-host-notice]");
      if (!notice) return;
      notice.hidden = false;
      notice.scrollIntoView({ behavior: "smooth", block: "nearest" });
      notice.focus({ preventScroll: true });
    });
    results.addEventListener("change", (event) => {
      if (event.target.matches("[data-draft-select-all]")) {
        for (const checkbox of results.querySelectorAll("[data-draft-id]")) {
          checkbox.checked = event.target.checked;
          if (checkbox.checked) selectedDrafts.add(Number(checkbox.dataset.draftId));
          else selectedDrafts.delete(Number(checkbox.dataset.draftId));
        }
      } else if (event.target.matches("[data-draft-id]")) {
        const id = Number(event.target.dataset.draftId);
        if (event.target.checked) selectedDrafts.add(id);
        else selectedDrafts.delete(id);
      }
      updateDraftControls();
    });
    results.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-bulk-delete-drafts]");
      if (!button || !selectedDrafts.size) return;
      const names = campaigns.filter((c) => selectedDrafts.has(c.id)).map((c) => c.title);
      const preview = names.slice(0, 5).join("\n") + (names.length > 5 ? `\n${en ? `and ${names.length - 5} more` : `외 ${names.length - 5}건`}` : "");
      const message = en
        ? `Delete these ${names.length} private drafts?\n${preview}`
        : `비공개 초안 ${names.length}건을 삭제할까요?\n${preview}`;
      if (!(await confirmAction(message))) return;
      button.disabled = true;
      try {
        await api("/admin/campaigns/drafts/bulk-delete", "POST", { ids: [...selectedDrafts] });
        toast(en ? `${names.length} drafts deleted.` : `비공개 초안 ${names.length}건을 삭제했습니다.`);
        await campaigns();
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    });
    document.querySelector("#campaign-search").oninput = () => { selectedDrafts.clear(); render(); };
    document.querySelector("#campaign-status").onchange = () => { selectedDrafts.clear(); render(); };
    render();
    if (role === "brand") {
      root.insertAdjacentHTML("beforeend", `<div class="section-heading"><div><h2>${t("다른 브랜드의 모집 현황")} <span class="muted">${otherCampaigns.length}</span></h2><p class="muted">${t("공개된 캠페인의 썸네일과 모집·신청 인원만 표시됩니다.")}</p></div></div>` +
        (otherCampaigns.length ? `<section class="campaign-grid">${otherCampaigns.map((c) =>
          `<article class="campaign-card other-brand-card"><div class="card-top">${badge(Date.now() < c.recruit_start ? "scheduled" : "recruiting")}<span class="muted">${esc(c.brand_name)}</span></div><div class="campaign-card-intro"><div><h3>${esc(window.ScentI18n.lang === "en" && c.title_en || c.title)}</h3><p class="small muted">${t("모집 인원")} <strong>${c.capacity}${t("명")}</strong> · ${t("신청 인원")} <strong>${c.applicant_count}${t("명")}</strong></p></div>${c.thumbnail_id ? `<div class="campaign-card-thumbnail"><img src="/api/work/brand/campaigns-overview/${c.id}/thumbnail" alt="" loading="lazy" decoding="async"></div>` : ""}</div></article>`
        ).join("")}</section>` : `<p class="muted">${t("현재 다른 브랜드의 모집 중인 캠페인이 없습니다.")}</p>`));
    }
  }
  const photoStates = new WeakMap();
  function photoCard(image, index) {
    return `<div class="photo-preview"><img src="${esc(image.url)}" alt="${esc(t("캠페인 사진"))} ${index + 1}"><button type="button" class="secondary" data-remove-photo="${index}">${t("삭제")}</button></div>`;
  }
  function photoEditor(images = []) {
    return `<section class="photo-editor" data-images="${esc(JSON.stringify(images))}"><h3>${t("캠페인 사진 (최대 4장)")}</h3><p class="note left">${t("JPG·PNG·WebP 사진을 선택하세요. 업로드 시 크기를 줄여 저장합니다. 사진 변경은 저장 버튼을 눌러야 반영됩니다.")}</p><input type="file" data-campaign-photos multiple accept="image/jpeg,image/png,image/webp" aria-label="${esc(t("캠페인 사진 선택"))}"><div class="photo-previews">${images.map(photoCard).join("")}</div><p class="photo-error form-error" role="alert" hidden></p></section>`;
  }
  function photoState(editor) {
    if (!photoStates.has(editor))
      photoStates.set(editor, JSON.parse(editor.dataset.images));
    return photoStates.get(editor);
  }
  async function preparePhoto(file) {
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 20 * 1024 * 1024
    )
      throw new Error(t("20MB 이하의 JPG·PNG·WebP 사진을 선택해 주세요."));
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error(t("사진 파일을 읽을 수 없습니다."));
    });
    try {
      const canvas = document.createElement("canvas");
      let scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)),
        quality = 0.85,
        blob;
      for (let attempt = 0; attempt < 12; attempt++) {
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality),
        );
        if (blob && blob.size <= 350 * 1024) break;
        if (quality > 0.5) quality -= 0.15;
        else scale *= 0.8;
      }
      if (!blob || blob.size > 350 * 1024)
        throw new Error(
          t("사진 크기를 줄이지 못했습니다. 다른 사진을 선택해 주세요."),
        );
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      return { data, url: URL.createObjectURL(blob) };
    } finally {
      bitmap.close();
    }
  }
  root.addEventListener("change", async (event) => {
    const input = event.target;
    if(input.name === "decision" && input.form?.dataset.task === "onboarding-review"){
      const form=input.form,feedback=form.elements.feedback,defaultFeedback=form.dataset.rejectionFeedback || "";
      if(input.value === "rejected" && !feedback.value.trim()) feedback.value=defaultFeedback;
      if(input.value === "approved" && feedback.value.trim()===defaultFeedback.trim()) feedback.value="";
      feedback.required=input.value === "rejected";
      return;
    }
    if (!input.matches("[data-campaign-photos]")) return;
    const editor = input.closest(".photo-editor"),
      state = photoState(editor),
      error = editor.querySelector(".photo-error"),
      files = Array.from(input.files);
    error.hidden = true;
    editor.dataset.processing = "true";
    input.disabled = true;
    const prepared = [];
    try {
      if (state.length + files.length > 4)
        throw new Error(t("캠페인 사진은 최대 4장까지 등록할 수 있습니다."));
      for (const file of files) prepared.push(await preparePhoto(file));
      state.push(...prepared);
      editor.querySelector(".photo-previews").innerHTML = state
        .map(photoCard)
        .join("");
    } catch (e) {
      prepared.forEach((photo) => URL.revokeObjectURL(photo.url));
      error.textContent = e.message;
      error.hidden = false;
    } finally {
      editor.dataset.processing = "false";
      input.disabled = false;
      input.value = "";
    }
  });
  root.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-photo]");
    if (!button) return;
    const editor = button.closest(".photo-editor");
    if (editor.dataset.processing === "true") return;
    const state = photoState(editor),
      removed = state.splice(Number(button.dataset.removePhoto), 1)[0];
    if (removed?.data) URL.revokeObjectURL(removed.url);
    editor.querySelector(".photo-previews").innerHTML = state
      .map(photoCard)
      .join("");
  });
  function englishEditor(c = {}) {
    return `<details><summary>English campaign content (optional)</summary><p class="note left">Leave blank for automatic English translation. Enter English text to override the translation.</p>${input("title_en", "Campaign title (English)", "text", 'maxlength="400"', c.title_en || "")}${input("product_en", "Product name (English)", "text", 'maxlength="400"', c.product_en || "")}${textarea("description_en", "Product description (English)", 'maxlength="8000" rows="4"', c.description_en || "")}${textarea("guidelines_en", "Content guidelines (English)", 'maxlength="12000" rows="5"', c.guidelines_en || "")}</details>`;
  }
  const brandOptions = (brands, selected) => brands.map((brand) =>
    `<option value="${brand.id}" ${brand.id === selected ? "selected" : ""}>${esc(brand.name)} · ${esc(brand.email || brand.username)}</option>`
  ).join("");
  async function campaignForm() {
    const brands = role === "admin" ? (await api("/admin/brands")).brands : [];
    root.innerHTML =
      heading(
        t("새 캠페인 만들기"),
        t("모집부터 최종 업로드까지의 기준을 설정해 주세요."),
      ) +
      html`<form class="panel editor" data-task="campaign">
        ${role === "admin" ? `<label>${t("담당 브랜드")}<select name="brand_id" required><option value="">${t("브랜드를 선택해 주세요")}</option>${brandOptions(brands)}</select></label><p class="note left">${t("선택한 브랜드 계정에 비공개 초안이 표시됩니다. 내용을 검토한 뒤 게시해 주세요.")}</p>` : ""}
        <h2>제품과 협업 정보</h2>
        ${input("title", t("캠페인명"), "text", 'required minlength="2" maxlength="100"')}${input("product", t("제품명"), "text", 'required minlength="2" maxlength="200"')}${input("product_url", t("제품·브랜드 링크 (선택)"), "url", 'maxlength="2000" placeholder="https://example.com/product"')}${textarea("description", t("제품 소개"), 'required minlength="10" maxlength="4000" rows="4"')}${textarea("guidelines", t("콘텐츠 가이드라인"), 'maxlength="6000" rows="5"')}${input("guidelines_url", t("콘텐츠 가이드 링크 (선택)"), "url", 'maxlength="2000" placeholder="https://docs.google.com/document/d/..."')}
        <p class="note left">
          ${t("텍스트 또는 가이드 링크를 입력해 주세요. 문서 공유 권한은 참여자가 볼 수 있도록 설정해 주세요.")}
        </p>
        <div class="form-grid">
          ${input("capacity", t("모집 인원"), "number", 'required min="1" max="500"', "10")}<label
            >보상 유형<select name="pay_type">
              <option value="gifted">무가 · 제품 제공</option>
              <option value="paid">유가 · 제품 + 활동비</option>
            </select></label
          >${input("compensation", t("활동비 (원 · 무가일 때 0)"), "number", 'required min="0" max="100000000"', "0")}
        </div>
        <label class="check"
          ><input type="checkbox" name="review_required" checked /><span
            >초안 검수 필요 (해제하면 최종 SNS 링크만 제출)</span
          ></label
        >
        <h2>일정</h2>
        <p class="note left">
          모든 마감은 해당 날짜 종료 시점(한국 시간 자정) 기준입니다.
        </p>
        <div class="form-grid">
          ${input("recruit_start_date", t("모집 시작일"), "date", "required", today())}${input("recruit_date", t("모집 마감일"), "date", "required")}${input("draft_date", t("초안 제출 마감일"), "date", "required")}${input("final_date", t("최종 업로드 마감일"), "date", "required")}
        </div>
        <p class="note left">
          ${t("임시저장 후 상세 화면에서 내용을 검토하고 게시할 수 있습니다. 게시 전에는 인플루언서에게 보이지 않습니다.")}
        </p>
        ${photoEditor()}${englishEditor()}${submit(t("임시저장"))}
      </form>`;
  }
  document.addEventListener("change", (event) => {
    if (event.target.name === "review_required") syncReviewFields();
  });
  function syncReviewFields() {
    document
      .querySelectorAll('input[name="review_required"]')
      .forEach((toggle) => {
        const draft = toggle.form.querySelector('[name="draft_date"]');
        if (draft) {
          draft.disabled = !toggle.checked;
          draft.required = toggle.checked;
          draft.closest("label").hidden = !toggle.checked;
        }
      });
  }
  async function campaignDetail(id) {
    const { campaign: c, applications } = await api(`/campaigns/${id}`);
    const brands = role === "admin" ? (await api("/admin/brands")).brands : [];
    root.innerHTML =
      heading(
        esc(c.title),
        `${esc(c.brand_name)} · ${esc(c.product)}`,
        badge(campaignStatus(c)),
      ) +
      html`<section class="kpi-grid">
          ${kpi(t("모집 인원"), c.capacity)}${kpi(t("지원"), applications.length)}${kpi(t("보상"), c.pay_type === "paid" ? money(c.compensation) + t("원") : t("제품 제공"))}${kpi(t("모집 마감"), esc(c.recruit_date))}
        </section>
        <section class="panel">
          ${c.images?.length ? `<div class="campaign-gallery">${c.images.map((image, i) => `<a href="${esc(image.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(image.url)}" alt="${esc(t("캠페인 사진"))} ${i + 1}" loading="lazy"></a>`).join("")}</div>` : ""}
          <h2>제품 소개</h2>
          <p class="preline">${linkedText(c.description)}</p>
          ${c.product_url ? `<p>${link(c.product_url, t("제품·브랜드 사이트 보기"))}</p>` : ""}
          <h3>콘텐츠 가이드라인</h3>
          ${c.guidelines ? `<p class="preline">${linkedText(c.guidelines)}</p>` : ""}
          ${c.guidelines_url ? `<p>${link(c.guidelines_url, t("콘텐츠 가이드 문서 열기"))}</p>` : ""}
          <div class="deadline-strip">
            <span>모집 시작 <strong>${esc(c.recruit_start_date)}</strong></span
            ><span>모집 마감 <strong>${esc(c.recruit_date)}</strong></span
            >${c.review_required ? html`<span>초안 <strong>${esc(c.draft_date)}</strong></span>` : t("<span>초안 검수 없음</span>")}<span
              >최종 <strong>${esc(c.final_date)}</strong></span
            ><span>한국 시간 · 당일 자정 마감</span>
          </div>
        </section>
        ${role !== "influencer" ? `<div class="button-row"><button class="secondary" data-duplicate-campaign="${c.id}">${t("캠페인 복제")}</button></div>` : ""}
        ${c.is_draft && role !== "influencer" ? `<section class="panel"><h2>${t("게시 전 검토")}</h2><p>${t("캠페인 내용과 사진, 모집 일정, 콘텐츠 가이드를 확인해 주세요. 게시하면 인플루언서에게 공개됩니다.")}</p><form data-task="campaign-publish" data-id="${id}" data-confirm="${esc(t("이 캠페인을 게시하고 인플루언서에게 공개할까요?"))}">${submit(t("캠페인 게시"))}</form></section>` : ""}`;
    if (role === "admin")
      root.innerHTML += `<section class="panel" id="capacity-editor"><h2>${t("관리자 캠페인 관리")}</h2><form class="editor" data-task="campaign-capacity" data-id="${id}">${input("capacity", t("선정 정원"), "number", 'required min="1" max="500"', c.capacity)}<p class="note left">${t("일정과 가이드라인을 변경하지 않고 정원만 수정합니다. 이미 선정된 인원보다 작게 줄일 수 없습니다.")}</p>${submit(t("선정 정원 저장"))}</form><button class="secondary" data-delete-campaign="${id}">${t("캠페인 삭제")}</button></section>`;
    if (c._translationUnavailable)
      root.innerHTML +=
        '<div class="warning">English translation is temporarily unavailable for some content. The original is shown. Please try again later or ask the brand to add English content.</div>';
    if (role === "influencer") {
      const { profile } = await api("/profile");
      if(c.application_quota_exempt && c.status==='recruiting' && c.recruit_due>Date.now())
        root.innerHTML+=`<div class="notice">${t("이번 모집에 한해 동시 신청 한도와 관계없이 지원할 수 있습니다. 이 캠페인은 신청 한도에 포함되지 않습니다.")}</div>`;
      if (applications[0]?.withdrawn_at)
        root.innerHTML += `<div class="notice">${t("이 캠페인 지원을 취소했습니다. 모집 중이라면 다시 지원할 수 있습니다.")}</div>`;
      root.innerHTML += applications.length && !applications[0].withdrawn_at
        ? html`<section class="panel">
            <h2>내 지원 상태</h2>
            ${applicationBadge(applications[0])}
            <a class="text-link" href="/applications/${applications[0].id}"
              >참여 내역 보기 →</a
            >
          </section>`
        : c.status !== "recruiting"
          ? t('<div class="notice">모집이 마감되었습니다.</div>')
          : campaignStatus(c) === "scheduled"
            ? html`<div class="notice">
                ${esc(c.recruit_start_date)}부터 지원할 수 있습니다.
              </div>`
            : profile.blacklisted || profile.blocked_until > Date.now()
              ? t(
                  '<div class="warning">현재 노쇼 제재로 지원할 수 없습니다.</div>',
                )
              : !profile.complete
                ? html`<section class="panel">
                    <h2>프로필 등록이 필요합니다</h2>
                    <p>
                      캠페인 지원 전에 SNS 계정과 팔로워 정보를 등록해 주세요.
                    </p>
                    <a class="primary" href="/profile">프로필 완성하기 →</a>
                  </section>`
                : !profile.campaign_eligible
                  ? html`<section class="panel">
                      <h2>브론즈 홍보 인증이 필요합니다</h2>
                      <p>
                        홍보 자료를 제출하고 운영사 승인을 받은 후 캠페인에
                        지원할 수 있습니다.
                      </p>
                      <a class="primary" href="/profile">홍보 인증하기 →</a>
                    </section>`
                  : profile.application_quota?.remaining === 0 && !c.application_quota_exempt
                    ? `<section class="panel"><h2>${t("동시 신청 한도에 도달했습니다")}</h2><p>${t("기존 캠페인의 최종 SNS 링크를 제출한 뒤 추가 신청해 주세요.")}</p><p>${profile.application_quota.used} / ${profile.application_quota.limit}</p><a class="text-link" href="/applications">${t("내 캠페인")} →</a></section>`
                  : html`<form class="panel" data-task="apply" data-id="${id}">
                      <h2>이 캠페인에 지원하기</h2>
                      <p class="muted">
                        지원 시 연락처가 브랜드에 전달됩니다. 배송지는 선정된 뒤
                        해당 캠페인에 등록합니다.
                      </p>
                      <label class="check"
                        ><input
                          type="checkbox"
                          name="secondary_use_consent"
                          required
                        /><span
                          >[필수] 해당 캠페인에서 제작한 콘텐츠의 2차 활용에
                          동의합니다.</span
                        ></label
                      ><label class="check"
                        ><input
                          type="checkbox"
                          name="original_delivery_consent"
                          required
                        /><span
                          >[필수] 브랜드 검수 및 활용을 위해 고화질 원본 파일을
                          공유 링크로 제공하는 데 동의합니다.</span
                        ></label
                      >${submit(t("지원하기"))}
                    </form>`;
    } else {
      if (role === "admin" && applications.length === 0)
        root.innerHTML += `<form class="panel editor" data-task="campaign-brand" data-id="${id}"><h2>${t("담당 브랜드")}</h2><label>${t("브랜드 계정")}<select name="brand_id" required>${brandOptions(brands, c.brand_id)}</select></label><p class="note left">${t("지원자가 생기기 전까지 담당 브랜드를 변경할 수 있습니다.")}</p>${submit(t("담당 브랜드 저장"))}</form>`;
      if (c.status !== "completed") {
        const locked =
          !c.is_draft && (applications.length > 0 || c.status !== "recruiting");
        const canEditReview =
          !locked ||
          (role === "admin" &&
            c.status === "recruiting" &&
            applications.every((a) =>
              ["applied", "rejected"].includes(a.status),
            ));
        root.innerHTML += html`<section class="panel" id="campaign-editor">
          <details ${location.hash === "#campaign-editor" ? "open" : ""}>
            <summary>캠페인 편집</summary>
            <form class="editor" data-task="campaign-details" data-id="${id}">
              ${c.is_draft ? `<div class="warning">${t("비공개 초안입니다. 내용을 수정·저장한 뒤 위의 게시 버튼으로 공개해 주세요.")}</div>` : ""}
              ${input("title", t("캠페인명"), "text", 'required minlength="2" maxlength="100"', (c._original || c).title)}${input("product", t("제품명"), "text", 'required minlength="2" maxlength="200"', (c._original || c).product)}${input("product_url", t("제품·브랜드 링크 (선택)"), "url", 'maxlength="2000"', c.product_url)}${textarea("description", t("제품 소개"), 'required minlength="10" maxlength="4000" rows="4"', (c._original || c).description)}${textarea("guidelines", t("콘텐츠 가이드라인"), 'maxlength="6000" rows="5"', (c._original || c).guidelines)}${input("guidelines_url", t("콘텐츠 가이드 링크 (선택)"), "url", 'maxlength="2000" placeholder="https://docs.google.com/document/d/..."', c.guidelines_url)}
              <p class="note left">
                ${t("텍스트 또는 가이드 링크를 입력해 주세요. 문서 공유 권한은 참여자가 볼 수 있도록 설정해 주세요.")}
              </p>
              <div class="form-grid">
                ${input("capacity", t("모집 인원"), "number", 'required min="1" max="500"', c.capacity)}<label
                  >보상 유형<select name="pay_type" ${locked ? "disabled" : ""}>
                    <option
                      value="gifted"
                      ${c.pay_type === "gifted" ? "selected" : ""}
                    >
                      무가 · 제품 제공
                    </option>
                    <option
                      value="paid"
                      ${c.pay_type === "paid" ? "selected" : ""}
                    >
                      유가 · 제품 + 활동비
                    </option>
                  </select></label
                >${input("compensation", t("활동비 (원 · 무가일 때 0)"), "number", 'required min="0" max="100000000"' + (locked ? " readonly" : ""), c.compensation)}
              </div>
              <label class="check"
                ><input
                  type="checkbox"
                  name="review_required"
                  ${c.review_required ? "checked" : ""}
                  ${canEditReview ? "" : "disabled"}
                /><span
                  >초안 검수 필요 (해제하면 최종 SNS 링크만 제출)</span
                ></label
              >
              <h3>일정</h3>
              <div class="form-grid">
                ${input("recruit_start_date", t("모집 시작일"), "date", c.status === "recruiting" || c.is_draft ? "required" : "required readonly", c.recruit_start_date)}${input("recruit_date", t("모집 마감일"), "date", c.status === "recruiting" || c.is_draft ? "required" : "required readonly", c.recruit_date)}${input("draft_date", t("초안 제출 마감일"), "date", c.status === "recruiting" || c.is_draft ? "required" : "required readonly", c.draft_date)}${input("final_date", t("최종 업로드 마감일"), "date", c.status === "recruiting" || c.is_draft ? "required" : "required readonly", c.final_date)}
              </div>
              ${locked ? t('<p class="note left">모집 중에는 지원자가 있어도 일정을 수정할 수 있습니다. 보상 조건은 지원자가 생기면 변경할 수 없습니다. 초안 검수 방식은 선정 전까지 관리자만 변경할 수 있습니다.</p>') : ""}
              <p class="note left">
                모집 인원은 이미 선정된 인원보다 줄일 수 없습니다. 정보 수정 시
                진행 중인 지원자에게 알림이 전달됩니다.
              </p>
              ${photoEditor(c.images || [])}${englishEditor(c)}${submit(t(c.is_draft ? "임시저장" : "캠페인 수정 저장"))}
            </form>
          </details>
        </section>`;
        if (c.status === "closed")
          root.innerHTML += `<section class="panel"><h3>${t("최종 업로드 마감일 연장")}</h3><p class="note left">${t("모집이 마감된 캠페인도 최종 업로드 마감일을 연장할 수 있습니다. 진행 중인 선정자에게 알림이 전달됩니다.")}</p><form class="editor" data-task="campaign-final-deadline" data-id="${id}">${input("final_date", t("새 최종 업로드 마감일"), "date", "required", c.final_date)}${submit(t("마감일 연장 저장"))}</form></section>`;
      }
      const selectedApplications = applications.filter(
          (a) => !["applied", "rejected"].includes(a.status),
        ),
        selected = selectedApplications.length,
        confirmed = selectedApplications.filter(
          (a) => !!a.participation_confirmed_at,
        ).length,
        awaitingConfirmation = selectedApplications.filter(
          (a) =>
            a.status === "selected" &&
            !a.participation_confirmed_at &&
            (!a.participation_due || a.participation_due >= Date.now()),
        ).length,
        overdueConfirmation = selectedApplications.filter(
          (a) =>
            a.status === "selected" &&
            !a.participation_confirmed_at &&
            a.participation_due > 0 &&
            a.participation_due < Date.now(),
        ).length,
        withoutConfirmationRecord =
          selected - confirmed - awaitingConfirmation - overdueConfirmation,
        review = applications.filter((a) =>
          ["draft_submitted", "final_submitted"].includes(a.status),
        ).length;
      const participantRows = (tab) =>
        applications.filter(
          (a) =>
            tab === "all" ||
            (tab === "applicants" &&
              (["applied", "rejected"].includes(a.status) ||
                (a.status === "selected" && !a.participation_confirmed_at))) ||
            (tab === "shipping" &&
              (a.status === "shipping" ||
                (a.status === "selected" && !!a.participation_confirmed_at))) ||
            (tab === "review" &&
              [
                "draft_submitted",
                "revision_requested",
                "draft_approved",
                "final_submitted",
              ].includes(a.status)) ||
            (tab === "completed" && a.status === "completed") ||
            (tab === "no_show" && a.status === "no_show"),
        );
      const tabCount = (tab) =>
        `<span class="tab-count">${participantRows(tab).length}</span>`;
      root.innerHTML += html`<div class="section-heading">
          <h2>참여자 관리</h2>
          <span class="muted"
            >선정 ${selected}/${c.capacity} · 검수 대기 ${review}</span
          >
        </div>
        <div class="participation-counts" aria-label="${t("참여 확인")}">
          <span class="muted">${t("참여 확인")}</span>
          <span>${t("확인 완료")} <strong>${confirmed}</strong></span>
          <span
            >${t("확인 대기")} <strong>${awaitingConfirmation}</strong></span
          >
          ${overdueConfirmation ? `<span>${t("확인 기한 경과")} <strong>${overdueConfirmation}</strong></span>` : ""}
          ${withoutConfirmationRecord ? `<span>${t("기존 진행 · 확인 기록 없음")} <strong>${withoutConfirmationRecord}</strong></span>` : ""}
        </div>
        <p class="muted">${t("확인 대기자는 지원자 수에 포함하고, 배송에는 확인 완료자만 표시합니다.")}</p>
        <div class="tabs" id="participants" role="group" aria-label="참여자 단계">
          <button data-tab="all" class="active">전체 ${tabCount("all")}</button
          ><button data-tab="applicants">지원자 ${tabCount("applicants")}</button
          ><button data-tab="shipping">배송 ${tabCount("shipping")}</button
          ><button data-tab="review">검수 ${tabCount("review")}</button
          ><button data-tab="completed">완료 ${tabCount("completed")}</button
          ><button data-tab="no_show">노쇼 ${tabCount("no_show")}</button>
        </div>
        <form class="panel" data-task="final-selection" data-id="${id}">
          <h3>최종 선정</h3>
          <p class="note left">
            지원자를 선택한 뒤 최종 선정을 눌러 주세요. 선택만으로는 안내 메일이
            발송되지 않습니다.
          </p>
          <div class="button-row">
            <button class="secondary" type="button" data-select-all>
              미선정 지원자 전체 선택</button
            ><button class="secondary" type="button" data-clear-selection>
              선택 해제</button
            ><span id="selection-count" aria-live="polite"></span>
          </div>
          ${submit(t("최종 선정"))}
        </form>
        ${c.status === "closed" ? `<form class="panel" data-task="finalize-selection" data-id="${id}"><h3>${t("선정 결과 확정")}</h3><p class="note left">${c.selection_finalized_at ? t("선정 결과가 확정되었습니다. 미선정자는 내 캠페인에서 결과를 볼 수 있습니다.") : t("선정을 마친 뒤 확정하면 남은 지원자에게 미선정 상태가 표시됩니다. 이메일은 발송되지 않습니다.")}</p>${c.selection_finalized_at ? "" : submit(t("선정 결과 확정"))}</form>` : ""}
        <div id="applicants-table" class="panel table-wrap"></div>
        <section class="panel">
          <h3>배송 엑셀</h3>
          <p class="muted">
            배송지가 등록된 선정·배송 중 참여자의 정보를 내려받고 carrier,
            tracking_number 열을 입력해 업로드하세요. 송장번호 셀은 텍스트
            형식을 유지해 주세요.
          </p>
          <div class="button-row">
            <a class="secondary" href="/api/work/campaigns/${id}/shipments.xlsx"
              >배송지 XLSX 다운로드</a
            ><label class="secondary upload-label"
              >송장 XLSX 업로드<input
                id="shipping-file"
                type="file"
                accept=".xlsx"
                data-id="${id}"
            /></label>
          </div>
          <p class="form-error" id="import-error" role="alert" hidden></p>
        </section>
        <section class="panel">
          <h3>캠페인 운영</h3>
          <p>
            <a class="text-link" href="/api/work/campaigns/${id}/results.xlsx"
              >캠페인 결과 XLSX 다운로드 →</a
            >
          </p>
          ${
            !c.is_draft && c.status === "recruiting"
              ? html`<button
                  class="secondary"
                  data-campaign-action="close"
                  data-id="${id}"
                >
                  모집 마감하기
                </button>`
              : !c.is_draft && c.status === "closed"
                ? html`${c.recruit_due > Date.now() ? `<button class="secondary" data-campaign-action="reopen" data-id="${id}">${t("모집 다시 열기")}</button>` : ""}<button
                      class="secondary"
                      data-campaign-action="complete"
                      data-id="${id}"
                    >
                      캠페인 종료하기
                    </button>
                    <p class="note left">
                      진행 중인 활동과 미처리 지원자가 없어야 종료할 수
                      있습니다.
                    </p>`
                : c.is_draft
                  ? `<p class="muted">${t("비공개 초안입니다. 모집 인원과 일정·가이드라인을 설정한 후 공개해 주세요.")}</p>`
                  : t('<p class="muted">종료된 캠페인입니다.</p>')
          }
        </section>`;
      const draftKey = "seoul-selection:" + id;
      let saved = [];
      try {
        saved = JSON.parse(sessionStorage.getItem(draftKey) || "[]");
      } catch {}
      const chosen = new Set(
        Array.isArray(saved)
          ? saved.filter((n) =>
              applications.some(
                (a) =>
                  a.id === n &&
                  a.status === "applied" &&
                  (!c.is_draft || !!c.import_key),
              ),
            )
          : [],
      );
      const updateSelection = () => {
        sessionStorage.setItem(draftKey, JSON.stringify([...chosen]));
        const form = document.querySelector('[data-task="final-selection"]');
        form.dataset.applicationIds = JSON.stringify([...chosen]);
        form.dataset.names = JSON.stringify(
          applications
            .filter((a) => chosen.has(a.id))
            .map((a) => a.influencer_name),
        );
        document.querySelector("#selection-count").textContent =
          t("선택") +
          ": " +
          chosen.size +
          " / " +
          t("남은 정원") +
          ": " +
          Math.max(0, c.capacity - selected);
        form.querySelector("button[type=submit]").disabled = !chosen.size;
        document
          .querySelectorAll("[data-select-applicant]")
          .forEach(
            (input) =>
              (input.checked = chosen.has(
                Number(input.dataset.selectApplicant),
              )),
          );
      };
      root.querySelector("[data-select-all]").onclick = () => {
        applications
          .filter(
            (a) => a.status === "applied" && (!c.is_draft || !!c.import_key),
          )
          .forEach((a) => chosen.add(a.id));
        updateSelection();
      };
      root.querySelector("[data-clear-selection]").onclick = () => {
        chosen.clear();
        updateSelection();
      };
      document.querySelector("#applicants-table").onchange = (event) => {
        const input = event.target;
        if (!input.matches("[data-select-applicant]")) return;
        const n = Number(input.dataset.selectApplicant);
        if (input.checked) chosen.add(n);
        else chosen.delete(n);
        updateSelection();
      };
      function table(tab) {
        const rows = participantRows(tab);
        document.querySelector("#applicants-table").innerHTML = rows.length
          ? html`<table>
              <thead>
                <tr>
                  <th>선택</th>
                  <th>인플루언서</th>
                  <th>${t("국적")}</th>
                  <th>${t("SNS 계정")}</th>
                  <th>${t("팔로워 · 등급")}${gradeInfo()}</th>
                  <th>${t("참여 횟수")}${participationInfo()}</th>
                  <th>상태</th>
                  <th>${t("참여 확인")}</th>
                  <th>활동</th>
                </tr>
              </thead>
              <tbody>
                ${rows
                  .map(
                    (a) =>
                      html`<tr data-application-id="${a.id}">
                        <td data-label="${t("선택")}">
                          ${a.status === "applied" && (!c.is_draft || !!c.import_key) ? `<input type="checkbox" data-select-applicant="${a.id}" aria-label="${esc(a.influencer_name)} ${t("선택")}">` : "—"}
                        </td>
                        <td data-label="${t("인플루언서")}">
                          <strong>${esc(a.influencer_name)}</strong
                          ><small>${esc(a.influencer_email)}</small>
                        </td>
                        <td data-label="${t("국적")}">
                          ${esc(t(a.nationality || "미등록"))}
                        </td>
                        <td
                          class="applicant-social"
                          data-label="${t("SNS 계정")}"
                        >
                          ${socialAccountLink(a.social_url)}
                        </td>
                        <td data-label="${t("팔로워 · 등급")}">
                          <span class="applicant-card-label"
                            >${t("팔로워 · 등급")}${gradeInfo()}</span
                          >
                          ${money(a.followers)} ·
                          ${tierName(a.tier, a.completed_count, a.onboarding_approved)}
                        </td>
                        <td data-label="${t("참여 횟수")}">
                          <span class="applicant-card-label"
                            >${t("참여 횟수")}${participationInfo()}</span
                          >
                          ${t("완료")} ${a.completed_count}${t("회")}<small
                            >${t("진행 중")}
                            ${a.active_count || 0}${t("건")}</small
                          >
                        </td>
                        <td data-label="${t("상태")}">
                          ${applicationBadge(a)}${a.best ? " ★ Best" : ""}
                        </td>
                        <td data-label="${t("참여 확인")}">
                          ${a.status === "applied" || a.status === "rejected" ? "—" : a.participation_confirmed_at ? `${t("확인 완료")}<small>${datetime(a.participation_confirmed_at)}</small>` : a.status === "selected" ? `${a.participation_due && a.participation_due < Date.now() ? t("확인 기한 경과") : t("확인 대기")}${a.participation_due ? `<small>${t("확인 마감")}: ${datetime(a.participation_due)}</small>` : ""}` : t("기존 진행 · 확인 기록 없음")}
                        </td>
                        <td data-label="${t("활동")}">
                          <a class="text-link" href="/applications/${a.id}"
                            >검토·관리 →</a
                          >
                        </td>
                      </tr>`,
                  )
                  .join("")}
              </tbody>
            </table>`
          : empty(
              t("해당 단계의 참여자가 없습니다"),
              t("다른 탭에서 진행 현황을 확인해 주세요."),
            );
        updateSelection();
      }
      const tabs = new Set(["all", "applicants", "shipping", "review", "completed", "no_show"]);
      const storedTab = new URLSearchParams(location.search).get("tab");
      let activeTab = tabs.has(storedTab) ? storedTab : "all";
      function showTab(tab, updateUrl = false) {
        activeTab = tab;
        document.querySelectorAll("[data-tab]").forEach((button) =>
          button.classList.toggle("active", button.dataset.tab === tab),
        );
        table(tab);
        if (updateUrl) {
          const url = new URL(location.href);
          url.searchParams.set("tab", tab);
          history.replaceState(history.state, "", url);
        }
      }
      document.querySelectorAll("[data-tab]").forEach((button) =>
        (button.onclick = () => showTab(button.dataset.tab, true)),
      );
      document.querySelector("#applicants-table").addEventListener("click", (event) => {
        const detail = event.target.closest('a[href^="/applications/"]');
        if (!detail) return;
        sessionStorage.setItem(`seoul-campaign-return:${id}`, JSON.stringify({
          tab: activeTab,
          applicationId: Number(detail.getAttribute("href").split("/").pop()),
        }));
      });
      showTab(activeTab);
      const returnKey = `seoul-campaign-return:${id}`;
      let returnState = null;
      try {
        returnState = JSON.parse(sessionStorage.getItem(returnKey) || "null");
      } catch {
        sessionStorage.removeItem(returnKey);
      }
      if (returnState && returnState.tab === activeTab) {
        sessionStorage.removeItem(returnKey);
        const row = document.querySelector(`#applicants-table [data-application-id="${returnState.applicationId}"]`);
        requestAnimationFrame(() =>
          (row || document.querySelector("#participants")).scrollIntoView({block: row ? "center" : "start", inline: "nearest"}),
        );
      }
    }
  }
  async function myApplications() {
    const { applications } = await api("/applications");
    root.innerHTML =
      heading(
        t("내 캠페인"),
        t("현재 단계의 작업과 브랜드 피드백을 확인하세요."),
      ) +
      (applications.length
        ? applicationSections(applications)
        : empty(
            t("참여 중인 캠페인이 없습니다"),
            t("캠페인 찾기에서 첫 협업을 시작해 주세요."),
          ));
  }
  function actionForm(a, action, fields, label, confirm = "") {
    return `<form class="action-form" data-task="action" data-id="${a.id}" data-action="${action}" ${confirm ? `data-confirm="${esc(confirm)}"` : ""}>${fields}${submit(label)}</form>`;
  }
  function campaignGuidePanel() {
    return `<details class="panel campaign-guide" id="campaign-guide"><summary><strong>${t("캠페인 가이드 및 참고자료")}</strong><span>${t("촬영 전 브랜드 요구사항과 참고 이미지를 확인해 주세요.")}</span></summary><div class="campaign-guide-body"></div></details>`;
  }
  function campaignGuideContent(c) {
    const images = c.images?.length
      ? `<h3>${t("참고 이미지")}</h3><div class="campaign-gallery campaign-guide-images">${c.images.map((image, index) => `<figure><a href="${esc(image.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(image.url)}" alt="${t("참고 이미지")} ${index + 1}" loading="lazy"></a><a class="secondary" href="${esc(image.url)}?download=1" download="campaign-${c.id}-reference-${index + 1}.jpg">↓ ${t("이미지 저장")}</a></figure>`).join("")}</div>`
      : "";
    return `<h3>${t("제품 소개")}</h3><p class="preline">${linkedText(c.description)}</p>${c.product_url ? `<p>${link(c.product_url, t("제품·브랜드 사이트 보기"))}</p>` : ""}<h3>${t("콘텐츠 가이드라인")}</h3>${c.guidelines ? `<p class="preline">${linkedText(c.guidelines)}</p>` : ""}${c.guidelines_url ? `<p>${link(c.guidelines_url, t("콘텐츠 가이드 문서 열기"))}</p>` : ""}${images}${c._translationUnavailable ? `<p class="warning">${t("영어 번역을 불러오지 못한 내용은 원문으로 표시됩니다.")}</p>` : ""}<a class="text-link" href="/campaigns/${c.id}">${t("캠페인 상세 전체 보기")} →</a>`;
  }
  async function applicationDetail(id) {
    const influencer = role === "influencer";
    const [{ application: a, events }, savedProfile] = await Promise.all([
      api(`/applications/${id}`),
      influencer ? api("/profile") : Promise.resolve(null),
    ]);
    const defaultShipping =
      savedProfile?.profile?.postal_code && savedProfile?.profile?.address
        ? savedProfile.profile
        : null;
    const useSavedShipping = !a.shipping_address_at && defaultShipping;
    const confirmationExpired = a.status === "selected" && a.participation_due > 0 && Date.now() >= a.participation_due;
    let actions = "",
      shippingAddressForm = "";
    if (influencer) {
      if (a.status === "applied" && !a.selection_finalized_at)
        actions = actionForm(
          a,
          "withdraw",
          "",
          t("지원 취소"),
          t("선정 전 지원을 취소할까요? 브랜드의 선정 대상에서 제외됩니다."),
        );
      if (
        ["applied", "selected"].includes(a.status) &&
        !confirmationExpired &&
        a.consent_version.startsWith("external-form-v2")
      )
        actions = `<form data-task="import-consent" data-id="${a.id}"><div class="warning">${t("외부 신청서로 등록된 지원입니다. 배송지 등록 전에 필수 동의를 확인해 주세요.")}</div><label class="check"><input type="checkbox" name="secondary_use_consent" required><span>${t("해당 캠페인의 2차 저작물 활용에 동의합니다.")}</span></label><label class="check"><input type="checkbox" name="original_delivery_consent" required><span>${t("고화질 원본 제공에 동의합니다.")}</span></label>${submit(t("추가 동의 저장"))}</form>`;
      if (
        a.status === "selected" &&
        !confirmationExpired &&
        !a.consent_version.startsWith("external-form-v2")
      )
        shippingAddressForm = actionForm(
          a,
          "address",
          input(
            "recipient_name",
            t("수령인"),
            "text",
            'required minlength="2" maxlength="60"',
            useSavedShipping
              ? defaultShipping.recipient_name || a.influencer_name
              : a.recipient_name || a.influencer_name,
          ) +
            input(
              "phone",
              t("연락처"),
              "tel",
              'required minlength="8" maxlength="30"',
              useSavedShipping
                ? defaultShipping.shipping_phone || a.phone
                : a.phone,
            ) +
            addressLookupFields(
              useSavedShipping ? defaultShipping.postal_code : a.postal_code,
              useSavedShipping ? defaultShipping.address : a.address,
              useSavedShipping ? defaultShipping.address_detail : a.address_detail,
            ) +
            `<div class="notice"><strong>${t("이번 캠페인 참여 확인")}</strong><p>${t("배송지를 확인한 뒤 아래 항목을 모두 체크해 주세요. 기존에 저장한 주소를 사용해도 이번 캠페인에 대한 확인이 필요합니다.")}</p>${a.guidelines ? `<p class="preline">${esc(a.guidelines)}</p>` : ""}${a.guidelines_url ? `<p>${link(a.guidelines_url, t("콘텐츠 가이드 문서 열기"))}</p>` : ""}<p>${t("최종 업로드 마감")}: ${esc(a.final_date)}</p></div><label class="check"><input type="checkbox" name="participation_confirmed" required><span>${t("이번 캠페인에 참여할 의사가 있습니다.")}</span></label><label class="check"><input type="checkbox" name="guidelines_confirmed" required><span>${t("콘텐츠 가이드를 확인했습니다.")}</span></label><label class="check"><input type="checkbox" name="deadline_confirmed" required><span>${t("안내된 기간 내 콘텐츠를 성실하게 업로드하겠습니다.")}</span></label>`,
          t("배송지 저장"),
        );

      if (
        a.review_required &&
        ["shipping", "revision_requested"].includes(a.status)
      )
        actions = actionForm(
          a,
          "draft",
          input(
            "url",
            t("검수용 초안 링크"),
            "url",
            'required placeholder="https://example.com/video"',
          ) +
            t(
              '<p class="note left">Drive, Dropbox, YouTube 등 웹 링크를 입력할 수 있습니다. 브랜드가 열어볼 수 있도록 보기 권한을 허용해 주세요.</p><label class="check"><input type="checkbox" name="public_confirmed" required> 링크 공개 보기 권한을 확인했습니다.</label>',
            ),
          a.status === "revision_requested"
            ? t("수정 초안 제출")
            : t("초안 링크 제출"),
        );
      if (
        a.status === "draft_approved" ||
        (!a.review_required && (["shipping", "draft_submitted", "revision_requested", "draft_approved"].includes(a.status) || (a.status === "selected" && a.participation_confirmed_at))) ||
        (["final_submitted", "completed"].includes(a.status) && a.final_url)
      )
        actions = (a.content_links?.length || 0) < 3 ? actionForm(
          a,
          "final",
          input(
            "url",
            t("최종 SNS 게시물 URL (최대 3개)"),
            "url",
            'required placeholder="https://www.instagram.com/reel/…"',
          ),
          a.final_url ? t("콘텐츠 링크 추가") : t("최종 URL 제출"),
          a.final_url ? "" : t("콘텐츠의 SNS 게시물 URL을 최종 제출할까요?"),
        ) : `<p class="notice">${t("최종 콘텐츠 링크 3개를 모두 제출했습니다. 아래에서 기존 링크를 수정할 수 있습니다.")}</p>`;
      if (!a.review_required && a.status === "selected" && !a.participation_confirmed_at)
        actions = `<p class="notice">${t("최종 콘텐츠를 제출하려면 먼저 위 배송 정보에서 참여 의사와 배송지를 확인해 주세요.")}</p>`;
      if (a.content_links?.length)
        actions += `<section class="content-links-editor"><h3>${t("제출한 콘텐츠 링크")}</h3>${a.content_links.map((item, index) => `<div class="content-link-item"><p>${index + 1}. ${link(item.url, t("게시물 열기"))}</p>${actionForm(a, "final", `<input type="hidden" name="link_id" value="${item.id}">${input("url", t("SNS 게시물 URL 수정"), "url", 'required placeholder="https://..."', item.url)}`, t("링크 수정 저장"))}</div>`).join("")}</section>`;
    } else {
      if (a.status === "applied")
        actions = `<div class="review-actions"><p class="note left">${t("캠페인 지원자 목록에서 선택한 뒤 최종 선정해 주세요.")}</p><a class="primary" href="/campaigns/${a.campaign_id}">${t("최종 선정하러 가기")}</a>${actionForm(a, "reject", textarea("note", t("반려 사유 (선택)"), 'maxlength="1000"'), t("지원 반려"), t("이 지원을 반려할까요?"))}</div>`;
      if (["selected", "shipping"].includes(a.status))
        actions = !a.address
          ? t(
              '<p class="notice">선정자가 배송지를 등록하면 배송정보를 입력할 수 있습니다.</p>',
            )
          : actionForm(
              a,
              "ship",
              input(
                "carrier",
                t("택배사"),
                "text",
                'required minlength="2" maxlength="40"',
                a.carrier,
              ) +
                input(
                  "tracking_number",
                  t("송장번호"),
                  "text",
                  'required minlength="5" maxlength="40"',
                  a.tracking_number,
                ),
              t("배송정보 등록"),
            );
      if (role === "admin" && confirmationExpired && !a.participation_confirmed_at && !a.tracking_number && Date.now() < a.final_due)
        actions += `<details><summary>${t("참여 확인 다시 열기")}</summary><p class="note left">${t("이 신청의 참여 확인을 최종 업로드 마감일까지 다시 열어 줍니다. 인플루언서가 직접 배송지와 필수 항목을 확인해야 합니다.")}</p><form class="action-form" data-task="reopen-participation" data-id="${a.id}" data-confirm="${esc(t("이 신청의 참여 확인 기한을 다시 열까요?"))}">${input("confirm_email", t("인플루언서 이메일 재입력"), "email", "required")}${submit(t("참여 확인 다시 열기"))}</form></details>`;
      if (a.status === "draft_submitted")
        actions = `<div class="review-actions">${actionForm(a, "approve", "", t("초안 승인"), t("초안을 승인하고 SNS 업로드를 요청할까요?"))}${actionForm(a, "revision", textarea("feedback", t("수정 요청 사유"), 'required minlength="5" maxlength="3000" rows="4"') + input("revision_date", t("수정 초안 제출 마감일"), "date", "required"), t("수정 요청"))}</div>`;
      if (a.status === "final_submitted")
        actions = actionForm(
          a,
          "complete",
          input(
            "views",
            t("직접 확인한 게시물 조회수"),
            "number",
            'required min="0" max="1000000000"',
            "0",
          ) +
            t(
              '<label class="check"><input type="checkbox" name="best"> 우수 활동자 · Best 태그 부여</label>',
            ),
          t("활동 완료 처리"),
          t(
            "이 활동을 완료하고 참여 횟수·등급에 반영할까요? 완료 처리는 한 번만 가능합니다.",
          ),
        );
      if (a.status === "final_submitted" && !a.tracking_number && a.address)
        actions += actionForm(a, "ship", input("carrier", t("택배사"), "text", 'required minlength="2" maxlength="40"') + input("tracking_number", t("송장번호"), "text", 'required minlength="5" maxlength="40"'), t("배송정보 등록"));
      if (
        ["draft_submitted", "draft_approved", "final_submitted"].includes(
          a.status,
        )
      )
        actions += html`<details>
          <summary>최종 마감일 연장</summary>
          ${actionForm(a, "extend", input("final_date", t("새 최종 마감일 (캠페인 전체 적용)"), "date", "required"), t("마감 연장"), t("이 캠페인 전체 참여자의 최종 마감일을 연장할까요? 이미 발생한 제재는 취소되지 않습니다."))}
        </details>`;
      if (role === "admin" && ["selected", "shipping", "revision_requested", "draft_approved"].includes(a.status) && !a.final_url)
        actions += `<details><summary>${t("노쇼 수동 처리")}</summary><p class="note left">${t("배송 및 참여 상황을 확인한 뒤 운영사가 직접 결정해 주세요. 노쇼 처리 시 지원 제한과 등급 페널티가 적용됩니다.")}</p>${actionForm(a, "no_show", input("confirm_email", t("인플루언서 이메일 재입력"), "email", "required") + textarea("note", t("노쇼 처리 사유"), 'required minlength="5" maxlength="1000" rows="3"'), t("노쇼 처리"), t("이 참여자를 노쇼로 처리하고 제재를 적용할까요?"))}</details>`;
      if (role === "admin" && a.status === "no_show")
        actions += `<details><summary>${t("노쇼 처리 취소")}</summary>${actionForm(a, "restore_no_show", input("confirm_email", t("인플루언서 이메일 재입력"), "email", "required") + textarea("note", t("노쇼 취소 사유"), 'required minlength="5" maxlength="1000" rows="3"'), t("노쇼 취소 및 참여 복구"), t("노쇼 기록과 해당 제재를 취소하고 이전 참여 단계로 되돌릴까요?"))}</details>`;
    }
    const effectiveDraft =
      a.status === "revision_requested" && a.revision_due
        ? date(a.revision_due - 1)
        : esc(a.draft_date);
    if (a.campaign_deleted_at)
      actions = `<p class="warning">${t("관리자가 삭제한 캠페인입니다. 참여 이력만 확인할 수 있습니다.")}</p>`;
    if (influencer && a.status === "applied" && a.selection_finalized_at)
      actions = `<p class="notice">${t("이번 캠페인에는 선정되지 않았습니다. 다른 캠페인에도 지원하실 수 있습니다.")}</p>`;
    root.innerHTML =
      heading(
        a.campaign_deleted_at
          ? esc(a.title)
          : `<a class="application-campaign-title" href="/campaigns/${Number(a.campaign_id)}" aria-label="${esc(a.title)} · ${esc(t("캠페인 상세 전체 보기"))}">${esc(a.title)} <span aria-hidden="true">↗</span></a>`,
        `${esc(a.influencer_name)} · ${esc(a.influencer_email)}`,
        applicationBadge(a),
      ) +
      html`<div class="deadline-strip">
          ${a.review_required ? html`<span>초안 마감 <strong>${effectiveDraft}</strong></span>` : t("<span>초안 검수 없음</span>")}<span
            >최종 마감 <strong>${esc(a.final_date)}</strong></span
          >
        </div>
        ${influencer && !a.campaign_deleted_at && a.final_due > 0 && Date.now() >= a.final_due && !["applied", "rejected", "no_show"].includes(a.status) ? `<p class="notice">${t("마감일 이후에도 초안과 최종 SNS 링크를 제출·수정할 수 있습니다. 초안 검수가 필요한 경우 승인 후 최종 링크를 제출해 주세요.")}</p>` : ""}
        ${a.status === "no_show" ? t('<div class="warning">노쇼 상태입니다. 지원 제한과 등급 페널티는 내 프로필에서 확인할 수 있습니다.</div>') : ""}
        ${influencer && hasCampaignGuide(a) ? campaignGuidePanel() : ""}
        <div class="detail-grid">
          <div>
            <section class="panel">
              <h2>제출 콘텐츠</h2>
              ${influencer ? "" : `<p>${t("참여 횟수")}${participationInfo()} · ${t("완료")} ${a.completed_count}${t("회")} · ${t("진행 중")} ${a.active_count || 0}${t("건")}</p>`}${!influencer ? `<p>${t("국적")}: ${esc(t(a.nationality || "미등록"))}</p>` : ""}${a.social_url ? html`<p>${link(a.social_url, t("인플루언서 SNS 프로필"))} · ${money(a.followers)} 팔로워 · ${tierName(a.tier, a.completed_count, a.onboarding_approved)}</p>` : ""}${a.draft_url ? html`<p>초안 · ${link(a.draft_url, t("초안 링크 열기"))}</p>` : a.review_required ? t('<p class="muted">초안 링크가 아직 제출되지 않았습니다.</p>') : t('<p class="muted">초안 검수 없음</p>')}${a.content_links?.length ? a.content_links.map((item, index) => html`<p>최종 ${index + 1} · ${link(item.url, t("SNS 게시물 보기"))}</p>`).join("") : ""}${a.best ? t('<span class="best">★ Best 활동</span>') : ""}${a.status === "completed" ? html`<p class="muted">브랜드 확인 조회수 ${money(a.views)}</p>` : ""}
            </section>
            <section class="panel">
              <h3>배송 정보</h3>
              <dl class="info-list">
                <dt>수령인</dt>
                <dd>${esc(a.recipient_name) || esc(a.influencer_name)}</dd>
                <dt>택배사</dt>
                <dd>${esc(a.carrier) || t("등록 전")}</dd>
                <dt>송장번호</dt>
                <dd>
                  ${esc(a.tracking_number) || t("등록 전")}${a.tracking_url ? `<p>${link(a.tracking_url, t("배송 조회"))}</p>` : ""}
                </dd>
                <dt>배송지</dt>
                <dd>
                  ${a.address ? `${esc(a.postal_code)} ${esc(a.address)} ${esc(a.address_detail)}` : t("선정 후 등록 대기")}
                </dd>
                <dt>연락처</dt>
                <dd>${esc(a.phone)}</dd>
              </dl>
              ${confirmationExpired ? `<p class="warning">${t(a.participation_confirmed_at ? "배송지 수정 기한이 지났습니다. 주소 변경이 필요하면 운영사에 문의해 주세요." : "참여 확인 기한이 지났습니다. 이 캠페인의 참여 확인과 배송지 수정이 마감되었습니다. 운영사에 문의해 주세요.")}</p>` : shippingAddressForm ? `<details ${!a.address || !a.participation_confirmed_at ? "open" : ""}><summary>${t(a.address ? "배송지 수정" : "배송지 등록")}${!a.participation_confirmed_at ? ` · ${t("참여 확인 필요")}` : ""}</summary><p class="note left">${a.participation_due ? `${t("확인 마감")}: ${datetime(a.participation_due)} · ${t("기한이 지나면 참여 확인과 배송지 수정이 마감됩니다.")}<br>` : ""}${t(useSavedShipping ? "내 프로필의 기본 배송지를 불러왔습니다. 이 캠페인의 배송지로 사용하려면 저장해 주세요." : "등록된 배송지를 확인하고 수정한 뒤 다시 저장해 주세요. 송장 등록 전까지 수정할 수 있습니다.")}</p>${shippingAddressForm}</details>` : ""}
              <p class="note left">
                ${a.tracking_url ? t("배송 조회를 누르면 택배사 페이지가 새 탭으로 열립니다. 발송 직후에는 조회 내역이 아직 없을 수 있습니다.") : a.tracking_number ? t("이 택배사는 자동 조회 링크를 지원하지 않습니다. 택배사 홈페이지에서 송장번호로 조회해 주세요.") : t("택배사와 송장번호가 등록되면 배송 조회 링크가 표시됩니다.")}
              </p>
            </section>
            <section class="panel">
              <h3>동의 기록</h3>
              <p>
                ${t("이번 캠페인 참여 확인")}:
                ${a.participation_confirmed_at ? `${t("확인 완료")} · ${datetime(a.participation_confirmed_at)}` : confirmationExpired ? t("확인 기한 경과") : a.status === "selected" ? t("확인 대기") : t("기존 진행 · 확인 기록 없음")}
              </p>
              <p class="small muted">
                2차 활용:
                ${a.secondary_use_consent ? t("동의 완료") : t("미동의")}<br />고화질
                원본 제공:
                ${a.original_delivery_consent ? t("동의 완료") : t("미동의")}<br />${datetime(a.consent_at)}
                · ${esc(a.consent_version)}
              </p>
            </section>
          </div>
          <div>
            <section class="panel">
              <h2>현재 단계의 작업</h2>
              ${influencer ? (a.review_required ? t('<p class="notice">선정 후 배송지 등록 → 배송 시작 후 검수용 초안 링크 제출 → 초안 승인 후 최종 SNS 게시물 링크 제출 순서로 진행합니다. 각 단계가 되면 아래에 제출 버튼이 표시됩니다.</p>') : t('<p class="notice">이 캠페인은 초안 검수가 없습니다. 참여 의사와 배송지를 확인한 뒤 콘텐츠를 게시하고 최종 SNS 링크를 제출해 주세요.</p>')) : ""}${
                a.feedback
                  ? html`<div class="feedback-box">
                      <strong>브랜드 수정 요청</strong>
                      <p class="preline">${esc(a.feedback)}</p>
                    </div>`
                  : ""
              }${actions || t('<p class="muted">현재 단계에서는 진행 상황을 확인해 주세요. 상태가 변경되면 알림으로 안내합니다.</p>')}
            </section>
            <section class="panel">
              <h2>협업 타임라인</h2>
              <ol class="timeline">
                ${events.map((e) => `<li>${badge(e.status)}<p class="preline">${esc(["revision_requested", "rejected", "withdrawn"].includes(e.status) ? e.note : window.ScentI18n.message(e.note))}</p>${e.link ? link(e.link, t("당시 제출 링크")) : ""}<small>${esc(e.actor_name || t("시스템"))} · ${datetime(e.created_at)}</small></li>`).join("")}
              </ol>
            </section>
          </div>
        </div>`;
    const guide = root.querySelector("#campaign-guide");
    guide?.addEventListener("toggle", async () => {
      if (!guide.open || guide.dataset.loading || guide.dataset.loaded) return;
      const content = guide.querySelector(".campaign-guide-body");
      guide.dataset.loading = "1";
      content.innerHTML = `<p class="muted">${t("캠페인 가이드를 불러오는 중입니다.")}</p>`;
      try {
        const { campaign } = await api(`/campaigns/${a.campaign_id}`);
        content.innerHTML = campaignGuideContent(campaign);
        guide.dataset.loaded = "1";
      } catch {
        content.innerHTML = `<p class="warning">${t("캠페인 가이드를 불러오지 못했습니다. 다시 펼쳐 주세요.")}</p>`;
      } finally {
        delete guide.dataset.loading;
      }
    });
  }
  function promotionPanel(profile, data) {
    const submission = data.submission;
    const status = submission
      ? {
          pending: t("검토 대기"),
          approved: t("승인 완료"),
          rejected: t("반려 · 재제출 필요"),
        }[submission.status]
      : t("미제출");
    if (profile.campaign_eligible)
      return `<section class="panel"><h2>${t("캠페인 지원 자격")}</h2><p>${t("브론즈 이상으로 캠페인에 지원할 수 있습니다. 홍보 인증은 완료 횟수에 포함되지 않습니다.")}</p></section>`;
    return `<section class="panel"><h2>${t("브론즈 홍보 인증")}</h2><p>${t("Seoul Scent 홍보 이미지와 아래 링크를 SNS 게시물 또는 스토리에 함께 올린 뒤 링크나 스크린샷을 제출해 주세요. 운영사 승인 후 캠페인에 지원할 수 있습니다.")}</p><div class="promotion-assets"><strong class="promotion-assets-title">${t("SNS에 함께 올릴 자료 2가지")}</strong><div class="promotion-asset"><span class="promotion-step" aria-hidden="true">1</span>${data.has_promotion_image ? `<img class="promotion-preview" src="/api/work/onboarding/promotion-image" alt="${t("Seoul Scent 홍보 이미지")}" loading="lazy"><a class="promotion-download" href="/api/work/onboarding/promotion-image" download="seoul-scent-promotion.jpg">↓ ${t("홍보 이미지 다운로드")}</a>` : `<span>${t("운영사에서 안내받은 홍보 이미지를 사용해 주세요.")}</span>`}</div><div class="promotion-asset"><span class="promotion-step" aria-hidden="true">2</span><span class="promotion-link-wrap"><strong>${t("필수 홍보 링크")}</strong>${link(data.promotion_link, data.promotion_link)}</span></div></div><p>${t("인증 상태")}: ${esc(status)}</p>${submission?.feedback ? `<p class="preline">${esc(submission.feedback)}</p>` : ""}${submission?.url ? `<p>${link(submission.url, t("제출한 홍보 링크"))}</p>` : ""}${submission?.image_url ? `<div class="campaign-gallery"><a href="${esc(submission.image_url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(submission.image_url)}" alt="${t("홍보 인증 스크린샷")}"></a></div>` : ""}${submission?.status === "pending" ? `<p>${t("운영사가 제출 자료를 확인하고 있습니다.")}</p>` : `<form class="editor" data-task="onboarding"><label>${t("홍보 게시물 링크 (선택)")}<input name="url" type="url" maxlength="2000" placeholder="https://..."></label><label>${t("홍보 인증 스크린샷 (선택)")}<input name="proof_image" type="file" accept="image/jpeg,image/png,image/webp"></label><p class="note left">${t("스토리는 사라질 수 있으니 링크가 포함된 화면의 스크린샷을 권장합니다. 링크 또는 이미지 중 하나는 필수입니다.")}</p><label class="check"><input name="confirmation" type="checkbox" required><span>${t("Seoul Scent 홍보 이미지와 필수 링크를 포함했습니다.")}</span></label>${submit(t("홍보 인증 제출"))}</form>`}</section>`;
  }
  function promotionAdmin(data) {
    return `<section class="panel" id="promotion-admin"><h2>${t("홍보 인증 관리")}</h2><p>${t("승인하면 브론즈 지원 자격만 부여합니다. 완료 횟수와 활동증명서는 늘어나지 않습니다.")}</p><form class="editor" data-task="promotion-image"><label>${t("공식 홍보 이미지")}<input name="proof_image" type="file" accept="image/jpeg,image/png,image/webp" required></label>${data.has_promotion_image ? `<p>${link("/api/work/onboarding/promotion-image", t("현재 홍보 이미지 보기"))}</p>` : ""}${submit(t("홍보 이미지 저장"))}</form>${data.submissions.length ? data.submissions.map((r) => `<article class="panel"><h3>${esc(r.name)}</h3><p>${esc(r.email)} · ${esc({ pending: t("검토 대기"), approved: t("승인 완료"), rejected: t("반려") }[r.status])}</p>${r.url ? link(r.url, t("제출한 홍보 링크")) : ""}${r.has_image ? `<div class="campaign-gallery"><a href="/api/work/onboarding/${r.id}/image" target="_blank" rel="noopener noreferrer"><img src="/api/work/onboarding/${r.id}/image" alt="${t("홍보 인증 스크린샷")}" loading="lazy"></a></div>` : ""}${r.feedback ? `<p class="preline">${esc(r.feedback)}</p>` : ""}${r.status === "pending" ? `<form class="editor" data-task="onboarding-review" data-id="${r.id}" data-rejection-feedback="${esc(data.default_rejection_feedback || '')}"><label>${t("검토 결과")}<select name="decision"><option value="approved">${t("승인")}</option><option value="rejected">${t("반려")}</option></select></label>${textarea("feedback", t("피드백 (반려 시 필수)"), 'maxlength="2000" rows="3"')}${submit(t("검토 결과 저장"))}</form>` : ""}</article>`).join("") : `<p>${t("제출된 홍보 인증이 없습니다.")}</p>`}</section>`;
  }
  const historyCards = (history = []) =>
    history.length
      ? `<section class="panel"><h2>${t("기존 프로젝트 이력")}</h2>${history.map((a) => `<div class="alert-row"><div><strong>${esc(a.title)}</strong><p>${t("완료")}${a.submitted_at ? " · " + esc(a.submitted_at) : ""}</p>${a.links.map((url) => link(url, t("콘텐츠 링크"))).join("<br>")}</div></div>`).join("")}</section>`
      : "";
  function addressTest() {
    root.innerHTML = heading(
      t("주소 검색 테스트"),
      t("실제 배송지를 바꾸지 않고 카카오 주소 검색과 한글 상세주소 안내를 확인할 수 있습니다."),
    ) + `<form class="panel editor" data-task="address-demo"><p class="note left">${t("검색 결과에서 주소를 선택한 뒤 상세주소도 입력해 보세요. 이 페이지의 내용은 저장되지 않습니다.")}</p>${addressLookupFields("", "", "")}${submit(t("입력 확인"))}<p class="notice" id="address-demo-result" role="status" hidden></p></form>`;
  }
  async function profile() {
    const [
      { profile: p, history, user_name: userName },
      certificate,
      onboarding,
    ] = await Promise.all([
      api("/profile"),
      api("/certificate"),
      api("/onboarding"),
    ]);
    root.innerHTML =
      heading(
        t("내 프로필"),
        t("브랜드에 전달할 국적·연락처·SNS 정보를 입력해 주세요."),
        `<a class="secondary" href="/account">${t("계정 정보 수정")}</a>`,
      ) +
      html`<section class="kpi-grid">
          ${kpi(t("현재 등급") + gradeInfo(), tierName(p.tier, p.completed_count, p.onboarding_approved))}${kpi(t("완료 캠페인"), p.completed_count)}${kpi(t("누적 조회수"), money(p.total_views))}${kpi(t("노쇼"), p.no_show_count)}
        </section>
        ${p.blacklisted ? t('<div class="warning">누적 노쇼로 신규 캠페인 지원이 영구 제한됩니다.</div>') : p.blocked_until > Date.now() ? html`<div class="warning">지원 제한 종료: ${datetime(p.blocked_until)}</div>` : ""}
        ${promotionPanel(p, onboarding)} ${historyCards(history)}
        <section class="panel">
          <h2>${t("앰버서더 수료증")}</h2>
          <p>
            ${t("캠페인 참여와 콘텐츠 업로드를 완료한 이력이 1건 이상이면 수료증을 발급할 수 있습니다. 이전 프로젝트의 완료 이력도 포함됩니다.")}
          </p>
          ${certificate.eligible ? `<p><strong>${t("수료증에 표시할 완료 캠페인")} · ${certificate.completed_count}${t("건")}</strong></p><ul class="certificate-projects">${certificate.activities.map((a) => `<li>${esc(a.title)}</li>`).join("")}</ul><button class="primary" data-certificate>${t(certificate.certificate_url ? "수료증 보기 / PDF 저장" : "수료증 발급 / PDF 저장")}</button>` : `<p class="muted">${t("아직 발급 조건을 충족하지 않았습니다.")}</p>`}
        </section>
        <form class="panel editor" data-task="profile">
          <p class="note left">
            ${t("지원 전에 SNS 계정과 팔로워 정보를 저장해 주세요. SNS 계정의 소유 여부는 브랜드가 선정 시 확인합니다.")}
          </p>
          ${input("nationality", t("국적"), "text", 'maxlength="80"', p.nationality || "")}${input("phone", t("연락처"), "tel", 'required minlength="8" maxlength="30"', p.phone)}${input("social_url", t("대표 SNS 프로필 링크"), "url", 'required maxlength="500"', p.social_url)}${input("followers", t("현재 팔로워 수"), "number", 'required min="0" max="100000000"', p.followers)}
          ${submit(t("프로필 저장"))}
        </form>
        <form class="panel editor" data-task="profile-shipping">
          <h2>${t("기본 배송지")}</h2>
          <p class="note left">
            ${t("선정된 캠페인에서 기본 배송지를 불러옵니다. 실제 배송지는 참여 내역에서 확인하고 저장해 주세요.")}
          </p>
          ${input("recipient_name", t("수령인"), "text", 'required minlength="2" maxlength="60"', p.recipient_name || userName)}${input("shipping_phone", t("배송 연락처"), "tel", 'required minlength="8" maxlength="30"', p.shipping_phone || p.phone)}${addressLookupFields(p.postal_code, p.address, p.address_detail)}
          ${submit(t("기본 배송지 저장"))}
        </form>`;
  }
  async function account() {
    const { account: a } = await api("/api/account");
    document.body.dataset.mustChange = a.must_change_password ? "1" : "0";
    root.innerHTML =
      heading(
        t("마이페이지"),
        t("계정 정보와 비밀번호를 수정할 수 있습니다."),
        role === "influencer"
          ? `<a class="secondary" href="/profile">${t("내 프로필")}</a>`
          : "",
      ) +
      `<form class="panel editor" data-task="account">
        ${a.username ? `<p>${t("브랜드 아이디")}: <strong>${esc(a.username)}</strong></p>` : ""}
        ${a.must_change_password ? `<div class="warning">${t("임시 비밀번호로 로그인했습니다. 새 비밀번호를 설정해야 서비스를 이용할 수 있습니다.")}</div>` : ""}
        ${role === "brand" ? input("brand_name", t("브랜드명"), "text", 'required minlength="2" maxlength="80"', a.brand_name) + input("contact_name", t("담당자명"), "text", `${a.username ? "" : "required"} minlength="2" maxlength="60"`, a.contact_name) : input("name", t("성함"), "text", 'required minlength="2" maxlength="60"', a.name)}
        ${input("phone", t("연락처"), "tel", `${a.username ? "" : "required"} minlength="8" maxlength="30" autocomplete="tel"`, a.phone)}
        ${input("email", t("이메일"), "email", `${a.username ? "" : "required"} maxlength="254" autocomplete="email"`, a.email)}
        ${input("current_password", t("현재 비밀번호"), "password", 'required maxlength="128" autocomplete="current-password"')}
        ${input("new_password", t("새 비밀번호 (변경할 때만 입력)"), "password", `${a.must_change_password ? "required" : ""} minlength="12" maxlength="128" autocomplete="new-password"`)}
        ${input("confirm_password", t("새 비밀번호 확인"), "password", `${a.must_change_password ? "required" : ""} minlength="12" maxlength="128" autocomplete="new-password"`)}
        <p class="note left">${t("이메일 또는 비밀번호를 변경하면 다른 기기의 로그인은 해제됩니다. 변경한 이메일로 앞으로의 안내 메일을 받습니다.")}</p>
        ${submit(t("계정 정보 저장"))}
      </form>`;
  }
  async function notifications() {
    const { notifications } = await api("/notifications");
    root.innerHTML =
      heading(
        t("알림"),
        t("선정·검수·마감 안내를 한곳에서 확인하세요."),
        t(
          '<button class="secondary" data-read-notifications>모두 읽음</button>',
        ),
      ) +
      (notifications.length
        ? `<section class="panel">${notifications.map((n) => `<a class="notification-row ${n.read_at ? "" : "unread"}" href="${esc(n.path)}"><span class="notification-dot"></span><div><p>${esc(window.ScentI18n.message(n.message))}</p><small>${datetime(n.created_at)}</small></div><span>→</span></a>`).join("")}</section>`
        : empty(
            t("새로운 알림이 없습니다"),
            t("캠페인 상태가 바뀌면 이곳에서 확인할 수 있습니다."),
          )) +
      t(
        '<p class="note left">현재 알림은 시스템 내부에서 제공됩니다. 이메일·SMS 발송은 외부 서비스 연결 후 활성화됩니다.</p>',
      );
  }
  let managedUsers = [];
  let usersListExpanded = true;
  try { usersListExpanded = localStorage.getItem("seoul-admin-user-list") !== "collapsed"; } catch {}
  let refreshUsers = async () => {};
  async function users() {
    const [{ users }, onboarding] = await Promise.all([
      api("/admin/users"),
      api("/admin/onboarding"),
    ]);
    managedUsers = users;
    const stats = () => {
      const influencers = users.filter((u) => u.role === "influencer");
      return `${kpi(t("전체 인플루언서"), influencers.length)}${kpi(t("캠페인 지원 가능"), influencers.filter((u) => u.can_apply).length)}${kpi(t("홍보 인증 검토 대기"), onboarding.submissions.filter((s) => s.status === "pending").length)}${kpi(t("지원 제한 중"), influencers.filter((u) => u.suspended_at || u.blacklisted || u.blocked_until > Date.now()).length)}`;
    };
    root.innerHTML =
      heading(
        t("인플루언서·등급관리"),
        t(
          "전체 인플루언서의 연락처·SNS·등급·참여 이력과 홍보 인증을 함께 관리합니다.",
        ),
        `<a class="secondary" href="/admin/settings">${t("등급 기준 설정")}</a>`,
      ) +
      `<section class="kpi-grid" id="user-stats">${stats()}</section>` +
      `<div class="button-row"><a class="secondary" href="#user-results">${t("인플루언서 목록")}</a><a class="secondary" href="#promotion-admin">${t("홍보 인증 관리")}</a><a class="secondary" href="#admin-imports">${t("회원·이력 엑셀 등록")}</a><a class="secondary" href="/api/work/admin/influencers.xlsx">${t("전체 명단 XLSX 다운로드")}</a><a class="secondary" href="/api/work/admin/brand-introduction.pdf">${t("브랜드 소개서 PDF")}</a><a class="secondary" href="/api/work/admin/brand-introduction.pptx">${t("브랜드 소개서 PPT")}</a><a class="secondary" href="/api/work/admin/reports/content-followers.xlsx">${t("콘텐츠 링크·팔로워 XLSX")}</a></div>` +
      `<div class="toolbar"><input id="user-search" aria-label="${t("인플루언서 검색")}" placeholder="${t("이름·이메일·연락처·국적 검색")}"><select id="user-role" aria-label="${t("계정 유형")} "><option value="influencer">${t("전체 인플루언서")}</option><option value="brand">${t("브랜드")}</option><option value="admin">${t("운영사")}</option><option value="all">${t("전체 계정")}</option></select><select id="user-grade" aria-label="${t("등급 필터")}"><option value="all">${t("전체 등급")}</option>${["basic", "bronze", "silver", "gold", "platinum"].map((value, i) => `<option value="${value}">${[t("일반"), t("브론즈"), t("실버"), t("골드"), t("플래티넘")][i]}</option>`).join("")}</select><select id="user-status" aria-label="${t("상태 필터")}"><option value="all">${t("전체 상태")}</option><option value="pending">${t("홍보 인증 검토 대기")}</option><option value="restricted">${t("지원 제한 중")}</option></select></div><div class="section-heading"><p id="user-count" class="muted" aria-live="polite"></p><button class="secondary" data-toggle-users aria-expanded="${usersListExpanded}" aria-controls="user-results">${t(usersListExpanded ? "목록 접기" : "목록 펼치기")}</button></div><div class="panel table-wrap" id="user-results" ${usersListExpanded ? "" : "hidden"}></div>`;
    const render = () => {
      document.querySelector("#user-stats").innerHTML = stats();
      const q = document
          .querySelector("#user-search")
          .value.trim()
          .toLowerCase(),
        roleFilter = document.querySelector("#user-role").value,
        gradeFilter = document.querySelector("#user-grade").value,
        statusFilter = document.querySelector("#user-status").value;
      const rows = users.filter((u) => {
        const grade =
          u.completed_count === 0 && !u.onboarding_approved
            ? "basic"
            : ["bronze", "silver", "gold", "platinum"][u.tier];
        return (
          (roleFilter === "all" || u.role === roleFilter) &&
          (gradeFilter === "all" ||
            (u.role === "influencer" && grade === gradeFilter)) &&
          (statusFilter === "all" ||
            (statusFilter === "restricted" &&
              (u.suspended_at || u.blacklisted || u.blocked_until > Date.now())) ||
            (statusFilter === "pending" &&
              onboarding.submissions.some(
                (s) => s.user_id === u.id && s.status === "pending",
              ))) &&
          [
            u.name,
            u.email,
            u.username,
            u.phone,
            u.social_url,
            u.nationality,
          ].some((v) =>
            String(v || "")
              .toLowerCase()
              .includes(q),
          )
        );
      });
      document.querySelector("#user-count").textContent =
        t("검색 결과") + ": " + rows.length;
      document.querySelector("#user-results").innerHTML = html`<table>
        <thead>
          <tr>
            <th>계정</th>
            <th>${t("국적")}</th>
            <th>${t("연락처 · SNS")}</th>
            <th>역할</th>
            <th>${t("등급 · 완료")}${gradeInfo()}</th>
            <th>노쇼 · 제한</th>
            <th>${t("이력·수료증")}</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((u) => `<tr><td data-label="${t("계정")}"><strong>${esc(u.name)}</strong><small>${esc(u.email || u.username || "—")}</small></td><td data-label="${t("국적")}">${esc(t(u.nationality || (u.role === "influencer" ? "미등록" : "—")))}</td><td data-label="${t("연락처 · SNS")}">${esc(u.phone || "—")}${u.social_url ? `<small>${link(u.social_url, t("SNS 프로필 보기"))}</small>` : ""}${u.role === "influencer" ? `<small>${t("팔로워")} ${money(u.followers)}</small>` : ""}</td><td data-label="${t("역할")}">${{ admin: t("운영사"), brand: t("브랜드"), influencer: t("인플루언서") }[u.role]}</td><td data-label="${t("등급 · 완료")}">${u.role === "influencer" ? html`${tierName(u.tier, u.completed_count, u.onboarding_approved)} · ${u.completed_count}회<br />${t("진행 중")} ${u.active_count}건<br />${money(u.total_views)} 조회` : "—"}</td><td data-label="${t("노쇼 · 제한")}">${u.role === "influencer" ? u.suspended_at ? t("계정 정지 · 메일 제외") : html`${u.no_show_count}회 · ${u.blacklisted ? t("영구 제한") : u.blocked_until > Date.now() ? date(u.blocked_until) + t("까지") : t("없음")}` : "—"}</td><td data-label="${t("이력·수료증")}">${u.role === "influencer" ? html`<button class="secondary" data-history="${u.id}">${t("이력·수료증 보기")}</button>${!u.suspended_at && (u.blacklisted || u.blocked_until > Date.now()) ? html`<button class="secondary" data-release="${u.id}">제재 검토</button>` : ""}` : "—"}</td></tr>`).join("")}
        </tbody>
      </table>`;
    };
    document.querySelector("#user-search").oninput = render;
    ["#user-role", "#user-grade", "#user-status"].forEach(
      (id) => (document.querySelector(id).onchange = render),
    );
    refreshUsers = async () => {
      const fresh = await api("/admin/users");
      users.splice(0, users.length, ...fresh.users);
      render();
    };
    render();
    root.insertAdjacentHTML("beforeend", promotionAdmin(onboarding));
    root.insertAdjacentHTML(
      "beforeend",
      `<section id="history-results"></section><dialog id="influencer-detail" class="influencer-detail" aria-labelledby="influencer-detail-title"><div id="influencer-detail-content"></div></dialog>`,
    );
    root.insertAdjacentHTML(
      "beforeend",
      `<form class="panel editor" id="admin-imports" data-task="activity-import"><h2>${t("기존 프로젝트 이력 등록")}</h2><p>${t("4개 프로젝트 원본 엑셀을 등록합니다. 프로젝트당 완료 횟수는 1회만 반영하며 기존 회원 이메일로 연결합니다.")}</p><label>${t("프로젝트 이력 엑셀 파일")}<input name="file" type="file" accept=".xlsx" required></label>${input("initial_password", t("신규 계정 임시 비밀번호"), "password", 'minlength="4" maxlength="128"', "0000")}<label class="check"><input type="checkbox" name="create_missing_accounts" checked><span>${t("계정이 없는 이메일은 파일의 이름으로 신규 등록합니다. 첫 로그인 시 비밀번호 변경이 필수입니다.")}</span></label>${submit(t("검토 후 등록"))}<div id="activity-import-result"></div></form>`,
    );
    root.insertAdjacentHTML(
      "beforeend",
      `<form class="panel editor" data-task="influencer-import">
      <h2>${t("인플루언서 엑셀 등록")}</h2><p>${t("기존 이메일은 건너뛰며 비밀번호와 권한을 변경하지 않습니다. 신규 회원은 첫 로그인 시 비밀번호를 반드시 변경해야 합니다.")}</p>
      <label>${t("지원서 엑셀 파일")}<input name="file" type="file" accept=".xlsx" required></label>
      ${input("initial_password", t("임시 비밀번호"), "password", 'required minlength="4" maxlength="128"', "0000")}
      ${submit(t("검토 후 등록"))}<div id="influencer-import-result"></div>
    </form>`,
    );
  }
  async function settings() {
    const [{ settings: s }, { audit }] = await Promise.all([
      api("/admin/settings"),
      api("/admin/audit"),
    ]);
    root.innerHTML =
      heading(t("운영 정책"), t("운영사가 직접 처리하는 노쇼 제재와 등급 기준을 설정하세요.")) +
      html`<form
          class="panel editor"
          data-task="settings"
          data-confirm="운영 정책을 변경하고 전체 인플루언서의 등급을 재계산할까요? 기존 노쇼 이력과 이미 발생한 지원 제한은 유지됩니다."
        >
          <h2>노쇼 제재</h2>
          <div class="form-grid">
            ${input("penalty_days", t("신규 지원 제한 일수"), "number", 'required min="1" max="365"', s.penalty_days)}${input("demotion", t("노쇼당 등급 강등 단계"), "number", 'required min="1" max="2"', s.demotion)}${input("blacklist_after", t("영구 제한 누적 노쇼 횟수"), "number", 'required min="1" max="10"', s.blacklist_after)}
          </div>
          <p class="note left">
            마감일이 지나도 노쇼는 자동 처리되지 않습니다. 참여자의 배송·제출
            상황을 확인한 뒤 운영사 계정에서 직접 처리해 주세요.
          </p>
          <h2>${t("등급 기준")}${gradeInfo()}</h2>
          <p class="muted">
            홍보 인증 승인 또는 완료 캠페인 1개 이상이면 브론즈입니다. 신규
            가입자는 일반 등급이며 홍보 인증은 완료 횟수에 포함하지 않습니다.
            실버·골드·플래티넘은 실제 완료 횟수로 승급합니다. 노쇼 강등과 지원
            제한은 유지됩니다.
          </p>
          ${[2, 3, 4].map((n) => `<h3>${tierName(n - 1)}</h3><div class="form-grid">${input(`tier${n}_count`, t("최소 완료 횟수"), "number", 'required min="1"', s[`tier${n}_count`])}</div>`).join("")}${submit(t("운영 정책 저장"))}
        </form>
        <section class="panel">
          <h3>운영 변경 기록</h3>
          ${audit.length ? audit.map((a) => `<p class="small">${esc(a.actor_name)} · ${esc({ settings: t("정책 변경"), release: t("지원 제한 해제"), email_retry: t("메일 재시도"), influencer_import: t("인플루언서 엑셀 등록"), activity_import: t("기존 프로젝트 이력 등록"), onboarding_review: t("홍보 인증 검토"), promotion_image: t("홍보 이미지 변경") }[a.action] || a.action)} · ${datetime(a.created_at)}</p>`).join("") : t('<p class="muted">변경 기록이 없습니다.</p>')}
        </section>`;
  }
  async function refreshCount() {
    const { unread } = await api("/notifications");
    document.querySelector("#notification-count").textContent = unread
      ? html`알림 ${unread}`
      : t("알림");
  }
  new MutationObserver(syncReviewFields).observe(root, {
    childList: true,
    subtree: true,
  });
  async function render() {
    const path = location.pathname;
    document
      .querySelectorAll(".nav-item")
      .forEach((a) =>
        a.classList.toggle(
          "nav-active",
          path === a.getAttribute("href") ||
            (a.getAttribute("href") === "/dashboard" &&
              path.startsWith("/dashboard/")),
        ),
      );
    try {
      if (document.body.dataset.mustChange !== "1" && path !== "/account")
        gradeRules = await api("/grade-guide");
      if (path.startsWith("/dashboard")) await dashboard();
      else if (path === "/campaigns/new") await campaignForm();
      else if (/^\/campaigns\/\d+$/.test(path))
        await campaignDetail(path.split("/")[2]);
      else if (path === "/campaigns") await campaigns();
      else if (path === "/applications") await myApplications();
      else if (/^\/applications\/\d+$/.test(path))
        await applicationDetail(path.split("/")[2]);
      else if (path === "/profile") await profile();
      else if (path === "/account") await account();
      else if (path === "/announcements") await creatorAnnouncement();
      else if (path === "/notifications") await notifications();
      else if (path === "/admin/address-test" && role === "admin") addressTest();
      else if (path === "/admin/users") await users();
      else if (path === "/admin/settings") await settings();
      else
        root.innerHTML = empty(
          t("페이지를 찾을 수 없습니다"),
          t("메뉴에서 다른 화면을 선택해 주세요."),
        );
      root.querySelectorAll("[data-address-mode]").forEach((mode) => syncAddressMode(mode.closest("form")));
      if (document.body.dataset.mustChange !== "1") await refreshCount();
    } catch (e) {
      root.innerHTML =
        heading(t("화면을 불러오지 못했습니다"), esc(e.message)) +
        t('<a class="text-link" href="/dashboard">대시보드로 돌아가기 →</a>');
    }
  }
  root.addEventListener("change", (event) => {
    if (event.target.name === "shipping_region") syncAddressMode(event.target.form);
  });
  root.addEventListener("input", (event) => {
    const field = event.target,
      action = field.form?.dataset.action;
    if (field.name === "address_detail" && (field.form?.dataset.task === "profile-shipping" || field.form?.dataset.task === "address-demo" || action === "address")) {
      field.setCustomValidity(/[A-Za-z]/.test(field.value) ? t("상세주소는 한글과 숫자로 입력해 주세요. 예: 302호") : "");
      return;
    }
    if (field.name !== "url" || !["draft", "final"].includes(action)) return;
    let valid = false;
    try {
      const url = new URL(field.value);
      valid =
        (action === "draft" ? ["http:", "https:"] : ["https:"]).includes(
          url.protocol,
        ) &&
        !url.username &&
        !url.password;
    } catch {}
    field.setCustomValidity(
      !field.value || valid
        ? ""
        : action === "draft"
          ? t("올바른 HTTP/HTTPS 웹 링크를 입력해 주세요.")
          : t("유효한 HTTPS 링크를 입력해 주세요."),
    );
  });
  root.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!form.dataset.task) return;
    event.preventDefault();
    const button = form.querySelector("button[type=submit]"),
      errorNode = form.querySelector(".form-error");
    errorNode.hidden = true;
    if (form.dataset.confirm && !(await confirmAction(form.dataset.confirm)))
      return;
    button.disabled = true;
    try {
      const editor = form.querySelector(".photo-editor");
      if (editor?.dataset.processing === "true")
        throw new Error(t("사진 준비 중입니다. 잠시 후 저장해 주세요."));
      const data = Object.fromEntries(new FormData(form));
      if (editor)
        data.images = photoState(editor).map((image) =>
          image.id ? { id: image.id } : { data: image.data },
        );
      form
        .querySelectorAll("[type=number]")
        .forEach((n) => (data[n.name] = Number(n.value)));
      form
        .querySelectorAll("[type=checkbox]:not(:disabled)")
        .forEach((n) => (data[n.name] = n.checked));
      if (data.brand_id !== undefined) data.brand_id = Number(data.brand_id);
      if (form.dataset.task === "profile-shipping" || form.dataset.task === "address-demo" || (form.dataset.task === "action" && form.dataset.action === "address")) {
        const overseas = data.shipping_region === "overseas";
        const detail = form.querySelector(`${overseas ? "[data-address-overseas]" : "[data-address-domestic]"} [name="address_detail"]`);
        detail.setCustomValidity(!overseas && /[A-Za-z]/.test(detail.value) ? t("상세주소는 한글과 숫자로 입력해 주세요. 예: 302호") : "");
        if (!detail.checkValidity()) {
          detail.reportValidity();
          return;
        }
        if (!overseas && (!/^\d{5}$/.test(data.postal_code || "") || !/[가-힣]{2,}/.test(data.address || "")))
          throw new Error(t("주소 검색으로 5자리 우편번호와 한국어 주소를 선택해 주세요."));
      }
      switch (form.dataset.task) {
        case "address-demo": {
          const result = form.querySelector("#address-demo-result");
          result.textContent = `${data.postal_code} ${data.address} ${data.address_detail || ""}`.trim();
          result.hidden = false;
          toast(t("주소 검색이 정상 동작합니다. 입력 내용은 저장되지 않았습니다."));
          return;
        }
        case "finalize-selection": {
          if (!(await confirmAction(t("남은 지원자에게 미선정 결과를 표시할까요? 이메일은 발송되지 않습니다.")))) return;
          await api(`/campaigns/${form.dataset.id}/finalize-selection`, "POST", {});
          break;
        }
        case "final-selection": {
          const ids = JSON.parse(form.dataset.applicationIds || "[]");
          if (!ids.length) throw new Error(t("선정할 지원자를 선택해 주세요."));
          if (
            !(await confirmAction(
              t("선택한 인원을 최종 선정하고 안내 메일을 발송할까요?") +
                "\n" +
                ids.length +
                t("명") +
                " · " +
                JSON.parse(form.dataset.names).join(", "),
            ))
          )
            return;
          await api(`/campaigns/${form.dataset.id}/selection`, "POST", {
            application_ids: ids,
          });
          sessionStorage.removeItem("seoul-selection:" + form.dataset.id);
          break;
        }
        case "onboarding":
        case "promotion-image": {
          const proof = form.querySelector("[name=proof_image]").files[0];
          let image;
          if (proof) {
            const photo = await preparePhoto(proof);
            image = photo.data;
            URL.revokeObjectURL(photo.url);
          }
          await api(
            form.dataset.task === "onboarding"
              ? "/onboarding"
              : "/admin/onboarding/promotion-image",
            "POST",
            { url: data.url, image, confirmation: data.confirmation },
          );
          break;
        }
        case "onboarding-review":
          await api(
            `/admin/onboarding/${form.dataset.id}/review`,
            "POST",
            data,
          );
          break;
        case "activity-import":
        case "influencer-import": {
          const activity = form.dataset.task === "activity-import";
          const endpoint = activity
            ? "/admin/activities/import"
            : "/admin/influencers/import";
          const file = form.querySelector("[name=file]").files[0];
          if (!file || file.size > 2 * 1024 * 1024)
            throw new Error(t("2MB 이하 XLSX 파일을 선택해 주세요."));
          const encoded = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const payload = {
            file: encoded,
            initial_password: data.initial_password,
            create_missing_accounts: activity && data.create_missing_accounts,
            dry_run: true,
          };
          const preview = await api(endpoint, "POST", payload);
          const result = form.querySelector(
            activity ? "#activity-import-result" : "#influencer-import-result",
          );
          const summary = (r) =>
            `${activity ? t("신규 완료 이력") : t("등록 대상")}: ${r.ready} · ${t("등록 완료")}: ${r.imported} · ${activity ? t("기존 이력") : t("기존 계정")}: ${r.existing}${activity ? " · " + t("계정 매칭 필요") + ": " + r.unmatched.length : ""} · ${t("검토 필요")}: ${r.issues.length}${activity ? " · " + t("신규 계정") + ": " + r.new_accounts.length : ""}`;
          result.innerHTML = `<p>${esc(summary(preview))}</p>${activity ? preview.new_accounts.map((r) => `<p>${t("신규 계정")}: ${esc(r.name)} · ${esc(r.email)}</p>`).join("") : ""}${activity ? preview.unmatched.map((r) => `<p>${esc(r.project)} · ${esc(r.email)} (${t("계정 매칭 필요")})</p>`).join("") : ""}${preview.issues.map((issue) => `<p>${issue.sheet ? esc(issue.sheet) + " · " : ""}${t("엑셀 행")}: ${issue.row} · ${esc(t(issue.reason))}</p>`).join("")}`;
          if (!preview.ready && !(activity && preview.existing)) return;
          if (
            !(await confirmAction(
              summary(preview) +
                "\n" +
                t(
                  activity
                    ? "기존 프로젝트 활동을 완료 이력으로 반영할까요?"
                    : "신규 인플루언서 계정을 등록할까요?",
                ),
            ))
          )
            return;
          const imported = await api(endpoint, "POST", {
            ...payload,
            dry_run: false,
          });
          result.innerHTML = `<p>${esc(summary(imported))}</p>${activity ? `<p>${t("계정 매칭 필요")}: ${imported.unmatched.length}</p>${imported.unmatched.map((r) => `<p>${esc(r.project)} · ${esc(r.email)}</p>`).join("")}` : `<p>${t("프로필 확인 필요")}: ${imported.needs_profile}</p>`}${imported.issues.map((issue) => `<p>${issue.sheet ? esc(issue.sheet) + " · " : ""}${t("엑셀 행")}: ${issue.row} · ${esc(t(issue.reason))}</p>`).join("")}`;
          if (!activity)
            form.querySelector("[name=initial_password]").value = "";
          toast(t("등록되었습니다."));
          await refreshUsers();
          return;
        }
        case "account":
          if (data.new_password !== data.confirm_password)
            throw new Error(t("새 비밀번호와 확인 값이 일치하지 않습니다."));
          await api("/api/account", "PUT", data);
          location.assign("/account");
          return;
        case "campaign": {
          const r = await api("/campaigns", "POST", data);
          location.assign("/campaigns/" + r.id);
          return;
        }
        case "campaign-brand":
          await api(`/admin/campaigns/${form.dataset.id}/brand`, "PUT", data);
          await render();
          return;
        case "import-consent":
          await api(`/applications/${form.dataset.id}/consent`, "POST", data);
          break;
        case "announcement-save":
          await api(form.dataset.id ? `/admin/announcements/${form.dataset.id}` : '/admin/announcements', form.dataset.id ? 'PUT' : 'POST', data);
          await creatorAnnouncement();
          toast(t("공지가 저장되었습니다."));
          break;
        case "campaign-capacity":
          await api(`/campaigns/${form.dataset.id}/capacity`, "PUT", data);
          break;
        case "campaign-final-deadline":
          await api(`/campaigns/${form.dataset.id}/final-deadline`, "PUT", data);
          break;
        case "campaign-details":
          await api(`/campaigns/${form.dataset.id}/details`, "PUT", data);
          break;
        case "campaign-publish":
          await api(`/campaigns/${form.dataset.id}/details`, "PUT", {
            publish: true,
          });
          toast(t("게시되었습니다."));
          await render();
          return;
        case "apply": {
          const r = await api(
            `/campaigns/${form.dataset.id}/apply`,
            "POST",
            data,
          );
          location.assign("/applications/" + r.id);
          return;
        }
        case "admin-profile":
          await api(`/admin/users/${form.dataset.id}/profile`, "PUT", data);
          document.querySelector("#influencer-detail").close();
          await refreshUsers();
          toast(t("저장되었습니다."));
          return;
        case "profile":
          await api("/profile", "PUT", data);
          break;
        case "profile-shipping":
          await api("/profile/shipping", "PUT", data);
          break;
        case "settings":
          await api("/admin/settings", "PUT", data);
          break;
        case "release":
          await api(`/admin/users/${form.dataset.id}/release`, "POST", data);
          break;
        case "reopen-participation":
          await api(`/admin/applications/${form.dataset.id}/reopen-participation`, "POST", data);
          break;
        case "action":
          await api(`/applications/${form.dataset.id}/action`, "POST", {
            ...data,
            action: form.dataset.action,
          });
          break;
      }
      toast(t("저장되었습니다."));
      await render();
    } catch (e) {
      errorNode.textContent = e.message;
      errorNode.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
  root.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    try {
      if (button.hasAttribute('data-new-announcement') || button.dataset.editAnnouncement) {
        const row = announcementRows.find(item => String(item.id) === button.dataset.editAnnouncement);
        document.getElementById('announcement-editor-container').innerHTML = announcementEditor(row);
        document.getElementById('announcement-editor').scrollIntoView({block:'start',behavior:'smooth'});
        return;
      }
      if ("addressSearch" in button.dataset) {
        await openAddressLookup(button);
        return;
      }
      if (button.dataset.duplicateCampaign) {
        if (!(await confirmAction(t("내용과 이미지를 복사한 비공개 초안을 만들까요? 새 모집 일정과 정원을 확인한 뒤 게시해 주세요.")))) return;
        button.disabled = true;
        try {
          const result = await api(`/campaigns/${button.dataset.duplicateCampaign}/duplicate`, "POST", {});
          location.assign(`/campaigns/${result.id}#campaign-editor`);
        } finally { button.disabled = false; }
        return;
      }
      if (button.dataset.deleteCampaign) {
        if (
          !(await confirmAction(
            t(
              "이 캠페인을 삭제할까요? 목록에서 제외하고 진행을 중단합니다. 기존 참여 이력과 완료 횟수는 보존됩니다.",
            ),
          ))
        )
          return;
        button.disabled = true;
        await api(`/campaigns/${button.dataset.deleteCampaign}`, "DELETE", {});
        toast(t("캠페인이 삭제되었습니다."));
        if (location.pathname.startsWith("/campaigns/"))
          location.assign("/campaigns");
        else await render();
        return;
      }
      if (button.dataset.campaignAction) {
        if (
          !(await confirmAction(
            button.dataset.campaignAction === "close"
              ? t(
                  "설정한 모집 마감일 전이라도 지금 즉시 모집을 마감할까요? 새 지원을 받을 수 없게 됩니다.",
                )
              : button.dataset.campaignAction === "reopen"
                ? t("모집 마감일 전까지 다시 지원을 받을까요?")
                : t("모든 활동을 확인하고 캠페인을 종료할까요?"),
          ))
        )
          return;
        button.disabled = true;
        await api(
          `/campaigns/${button.dataset.id}/${button.dataset.campaignAction}`,
          "POST",
          button.dataset.campaignAction === "close"
            ? { confirm_close: true }
            : {},
        );
        toast(t("처리되었습니다."));
        await render();
      }
      if (button.hasAttribute("data-read-notifications")) {
        await api("/notifications/read", "POST", {});
        await render();
      }
      if (button.hasAttribute("data-certificate")) {
        button.disabled = true;
        const certificate = await api("/certificate", "POST", {});
        location.assign(certificate.url);
        return;
      }
      if (button.dataset.adminCertificate) {
        button.disabled = true;
        const certificate = await api(
          `/admin/users/${button.dataset.adminCertificate}/certificate`,
          "POST",
          {},
        );
        location.assign(certificate.url);
        return;
      }
      if (button.dataset.emailRetry) {
        if (!(await confirmAction(t("이 안내 메일을 다시 발송할까요?"))))
          return;
        button.disabled = true;
        await api(
          `/admin/email/${button.dataset.emailRetry}/retry`,
          "POST",
          {},
        );
        toast(t("처리되었습니다."));
        await render();
      }
      if (button.dataset.release) {
        document.querySelector("#history-results").innerHTML = html`<form
          class="panel editor"
          data-task="release"
          data-id="${button.dataset.release}"
          data-confirm="이 인플루언서의 지원 제한을 해제할까요? 노쇼 이력과 등급 강등 기록은 유지됩니다."
        >
          <h2>지원 제한 검토</h2>
          ${textarea("note", t("해제 사유"), 'required minlength="5" maxlength="1000" rows="3"')}
          <p class="note left">
            해제 사유와 운영사 계정이 기록됩니다. 다음 노쇼 발생 시 기존 누적
            횟수에 따라 다시 제재됩니다.
          </p>
          ${submit(t("지원 제한 해제"))}
        </form>`;
        document
          .querySelector("#history-results")
          .scrollIntoView({ behavior: "smooth" });
      }
      if (button.hasAttribute("data-toggle-users")) {
        const list = document.querySelector("#user-results");
        usersListExpanded = !usersListExpanded;
        try { localStorage.setItem("seoul-admin-user-list", usersListExpanded ? "expanded" : "collapsed"); } catch {}
        list.hidden = !usersListExpanded;
        button.setAttribute("aria-expanded", String(usersListExpanded));
        button.textContent = t(usersListExpanded ? "목록 접기" : "목록 펼치기");
        return;
      }
      if (button.hasAttribute("data-close-influencer")) {
        document.querySelector("#influencer-detail").close();
        return;
      }
      if (button.dataset.history) {
        button.disabled = true;
        const person = managedUsers.find(
          (u) => String(u.id) === button.dataset.history,
        );
        const { applications, history, certificate } = await api(
          `/admin/users/${button.dataset.history}/history`,
        );
        const dialog = document.querySelector("#influencer-detail");
        document.querySelector("#influencer-detail-content").innerHTML =
          html` <div class="section-heading detail-heading">
              <div>
                <p class="muted">${t("인플루언서 상세")}</p>
                <h2 id="influencer-detail-title">${esc(person.name)}</h2>
              </div>
              <button class="secondary" data-close-influencer>
                ${t("닫기")}
              </button>
            </div>
            <dl class="influencer-fields">
              <div>
                <dt>${t("이메일")}</dt>
                <dd>${esc(person.email)}</dd>
              </div>
              <div>
                <dt>${t("국적")}</dt>
                <dd>${esc(t(person.nationality || "미등록"))}</dd>
              </div>
              <div>
                <dt>${t("연락처")}</dt>
                <dd>${esc(person.phone || "—")}</dd>
              </div>
              <div>
                <dt>${t("SNS 계정")}</dt>
                <dd>
                  ${person.social_url ? link(person.social_url, person.social_url) : "—"}
                </dd>
              </div>
              <div>
                <dt>${t("팔로워")}</dt>
                <dd>${money(person.followers)}</dd>
              </div>
              <div>
                <dt>${t("현재 등급")}</dt>
                <dd>
                  ${tierName(person.tier, person.completed_count, person.onboarding_approved)}
                </dd>
              </div>
              <div>
                <dt>${t("완료 횟수")}</dt>
                <dd>${person.completed_count}</dd>
              </div>
              <div>
                <dt>${t("진행 중")}</dt>
                <dd>${person.active_count}</dd>
              </div>
              <div>
                <dt>${t("노쇼 · 제한")}</dt>
                <dd>
                  ${person.no_show_count} ·
                  ${person.blacklisted ? t("영구 제한") : person.blocked_until > Date.now() ? date(person.blocked_until) + t("까지") : t("없음")}
                </dd>
              </div>
            </dl>
            <section class="panel certificate-admin">
              <h3>${t("앰버서더 수료증")}</h3>
              <p>
                ${t("완료 캠페인")} ${certificate.completed_count}${t("건")} ·
                ${t("콘텐츠 업로드와 완료 처리가 끝난 활동만 표시됩니다.")}
              </p>
              ${certificate.eligible ? `<ul class="certificate-projects">${certificate.activities.map((a) => `<li>${esc(a.title)}</li>`).join("")}</ul><button class="primary" data-admin-certificate="${person.id}">${t(certificate.certificate_url ? "발급된 수료증 보기 / PDF 저장" : "수료증 발급 / PDF 저장")}</button>` : `<p class="muted">${t("아직 발급 대상이 아닙니다.")}</p>`}
            </section>
            <details class="detail-history">
              <summary>${t("프로필 정보 수정")}</summary>
              <form
                class="editor"
                data-task="admin-profile"
                data-id="${person.id}"
              >
                ${input("name", t("성함"), "text", 'required minlength="2" maxlength="60"', person.name)}
                ${input("nationality", t("국적"), "text", 'maxlength="80"', person.nationality || "")}
                ${input("phone", t("연락처"), "tel", 'maxlength="30"', person.phone || "")}
                ${input("social_url", t("대표 SNS 프로필 링크"), "url", 'maxlength="500" placeholder="https://www.instagram.com/account"', person.social_url || "")}
                ${input("followers", t("현재 팔로워 수"), "number", 'required min="0" max="100000000"', person.followers)}
                ${submit(t("프로필 저장"))}
              </form>
            </details>
            <details open class="detail-history">
              <summary>${t("기존 프로젝트 참여 이력")}</summary>
              ${historyCards(history)}
            </details>
            <details open class="detail-history">
              <summary>${t("캠페인 지원·진행 이력")}</summary>
              <section class="panel">
                ${
                  applications.length
                    ? applications
                        .map(
                          (a) =>
                            html`<div class="alert-row">
                              <div>
                                ${applicationBadge(a)}
                                <strong>${esc(a.title)}</strong>
                                <p class="muted">
                                  ${esc(a.brand_name)} · ${a.views}
                                  조회${a.best ? " · Best" : ""}
                                </p>
                              </div>
                              <a class="text-link" href="/applications/${a.id}"
                                >상세 →</a
                              >
                            </div>`,
                        )
                        .join("")
                    : empty(
                        t("참여 이력이 없습니다"),
                        t("아직 지원한 캠페인이 없습니다."),
                      )
                }
              </section>
            </details>`;
        dialog.showModal();
      }
    } catch (e) {
      toast(e.message);
    } finally {
      button.disabled = false;
    }
  });
  root.addEventListener("change", async (event) => {
    const input = event.target;
    if (input.id !== "shipping-file" || !input.files[0]) return;
    const file = input.files[0],
      node = document.querySelector("#import-error");
    node.hidden = true;
    try {
      if (file.size > 2 * 1024 * 1024)
        throw new Error(t("2MB 이하 XLSX 파일을 선택해 주세요."));
      if (
        !(await confirmAction(
          t(
            "파일의 송장정보를 일괄 등록할까요? 모든 행이 유효할 때만 반영합니다.",
          ),
        ))
      )
        return;
      input.disabled = true;
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const { imported } = await api(
        `/campaigns/${input.dataset.id}/shipments/import`,
        "POST",
        { file: base64 },
      );
      toast(html`${imported}건의 송장이 등록되었습니다.`);
      await render();
    } catch (e) {
      node.textContent = e.message;
      node.hidden = false;
    } finally {
      input.disabled = false;
      input.value = "";
    }
  });
  render();
})();
