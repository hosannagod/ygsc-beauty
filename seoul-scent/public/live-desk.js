(() => {
  const mode = document.body.dataset.liveMode;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  async function api(path, method = "GET", data) {
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: data ? { "Content-Type": "application/json" } : undefined,
      body: data ? JSON.stringify(data) : undefined,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "요청을 처리하지 못했습니다.");
    return result;
  }
  const formData = (form) => Object.fromEntries(new FormData(form));
  function showError(id, message) {
    const node = document.getElementById(id);
    node.textContent = message;
    node.hidden = false;
  }
  if (mode === "apply") {
    const form = document.getElementById("live-apply-form");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("button[type=submit]");
      const issue = document.getElementById("live-form-error");
      issue.hidden = true;
      button.disabled = true;
      try {
        const data = formData(form);
        data.privacy_consent = form.elements.privacy_consent.checked;
        await api("/api/live/apply", "POST", data);
        form.hidden = true;
        document.getElementById("live-form-success").hidden = false;
      } catch (error) { showError("live-form-error", error.message); }
      finally { button.disabled = false; }
    });
    return;
  }
  if (mode === "complete") {
    const token = location.pathname.split("/").pop();
    const form = document.getElementById("live-complete-form");
    api(`/api/live/complete/${token}`).then(({ applicant }) => {
      document.getElementById("live-complete-recipient").textContent = `${applicant.name} · ${applicant.email}`;
      form.hidden = false;
    }).catch((error) => showError("live-complete-error", error.message));
    document.getElementById("live-address-search").addEventListener("click", async () => {
      const dialog=document.createElement("dialog");
      dialog.className="live-postcode-dialog";
      dialog.innerHTML='<div class="live-postcode-head"><strong>우편번호·주소 검색</strong><button type="button">닫기</button></div><div class="live-postcode-frame">주소 검색을 불러오는 중입니다.</div>';
      document.body.append(dialog);
      dialog.querySelector("button").addEventListener("click",()=>dialog.close());
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});
      dialog.showModal();
      try {
        if (!window.daum?.Postcode) await new Promise((resolve,reject)=>{
          const script=document.createElement("script");
          script.src="https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
          script.onload=()=>window.daum?.Postcode?resolve():reject(new Error("주소 검색을 불러오지 못했습니다."));
          script.onerror=()=>reject(new Error("주소 검색을 불러오지 못했습니다."));
          document.head.append(script);
        });
        if (!dialog.open) return;
        new window.daum.Postcode({oncomplete(data){
          form.elements.postal_code.value=data.zonecode;
          form.elements.address.value=data.address||data.roadAddress||data.jibunAddress;
          form.elements.address_detail.value="";
          dialog.close();
          form.elements.address_detail.focus();
        }}).embed(dialog.querySelector(".live-postcode-frame"));
      } catch(error) { dialog.close(); showError("live-complete-error",error.message); }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("button[type=submit]");
      document.getElementById("live-complete-error").hidden = true;
      button.disabled = true;
      try {
        const data = formData(form);
        data.terms_acknowledged = form.elements.terms_acknowledged.checked;
        await api(`/api/live/complete/${token}`, "POST", data);
        form.hidden = true;
        document.getElementById("live-complete-success").hidden = false;
      } catch (error) { showError("live-complete-error", error.message); }
      finally { button.disabled = false; }
    });
    return;
  }
  if (mode !== "admin") return;
  const initialStatus = new URLSearchParams(location.search).get("status");
  if (["new","hold","rejected","info_requested","info_submitted"].includes(initialStatus))
    document.getElementById("live-status-filter").value = initialStatus;
  let applicants = [], currentId = null, emailConfigured = false;
  const labels = { new: "검토 대기", hold: "보류", rejected: "미선별", info_requested: "정보 입력 대기", info_submitted: "정보 입력 완료" };
  const msg = (value, isError = false) => {
    const node = document.getElementById("live-admin-message");
    node.textContent = value;
    node.classList.toggle("live-error-inline", isError);
  };
  const safeLink = (value) => {
    try { const url = new URL(value); return url.protocol === "https:" ? url.href : ""; }
    catch { return ""; }
  };
  const date = (n) => n ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }).format(new Date(n)) : "—";
  const experienceBand = (value) => {
    const text = String(value ?? "").trim().toLowerCase();
    if (/^(없음|none|0회)$/.test(text)) return "none";
    if (/10회\s*이상|10\+/.test(text)) return "10+";
    if (/6회\s*[-~–]\s*10회|6[-~–]10/.test(text)) return "6-10";
    if (/1\s*[-~–]\s*5회|1[-~–]5/.test(text)) return "1-5";
    return "unknown";
  };
  const experienceRank = { none: 0, "1-5": 1, "6-10": 2, "10+": 3, unknown: -1 };
  function detail() {
    const node = document.getElementById("live-detail");
    const a = applicants.find((item) => item.id === currentId);
    if (!a) { node.innerHTML = "<p>지원자를 선택해 주세요.</p>"; return; }
    const link = safeLink(a.channel_url);
    const fields = [
      ["이메일", a.email], ["연락처", a.phone], ["활동 언어·타겟", a.language_targets],
      ["채널", a.platform], ["채널 입력값", a.channel_url], ["방송 경험", a.experience], ["가능 시간", a.availability],
      ["기존 회원", a.existing_user_id ? "연결 가능" : "없음"],
      ["과거 신청 주소", a.legacy_address || "없음 · 선별 후 재확인"],
      ["선별 메일", a.email_status ? `${a.email_status}${a.email_error ? ` · ${a.email_error}` : ""}` : "미발송"],
    ];
    if (a.status === "info_submitted") fields.push(
      ["계약용 본명", a.legal_name], ["배송 연락처", a.shipping_phone],
      ["확인된 배송지", `${a.postal_code} ${a.shipping_address} ${a.address_detail}`],
      ["확정 가능 일정", a.fixed_schedule],
    );
    node.innerHTML = `<div class="live-eyebrow">APPLICANT · #${a.id}</div><h2>${esc(a.name)} <span class="live-badge ${esc(a.status)}">${esc(labels[a.status] || a.status)}</span></h2><p>${esc(a.source === "google_forms_import" ? "Google Forms에서 가져옴" : "서울센트 신청 링크")}</p><hr><dl>${fields.map(([key,value])=>`<dt>${esc(key)}</dt><dd>${esc(value)}</dd>`).join("")}</dl>${link ? `<p><a class="live-channel-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">방송 채널 열기 ↗</a></p>` : ""}<hr><h3>지원자 메모</h3><p>${esc(a.notes || "등록된 메모가 없습니다.")}</p><div>${["new","hold","info_requested"].includes(a.status) ? `<button class="primary" data-action="select">${a.status==='info_requested'?'전용 링크 다시 보내기':'선별 · 메일 미리보기'}</button>` : ""}${a.info_link ? `<button data-action="copy-info-link">정보 입력 링크 복사</button>` : ""}${["new","hold","rejected"].includes(a.status) ? `<button data-action="hold">보류</button><button data-action="rejected">미선별</button>` : ""}</div>`;
  }
  function render() {
    const counts = { all: applicants.length, new: 0, info_requested: 0, info_submitted: 0 };
    for (const a of applicants) if (a.status in counts) counts[a.status]++;
    const selectedStatus = document.getElementById("live-status-filter").value;
    document.getElementById("live-stats").innerHTML = [
      ["지원자",counts.all,""],["대기 인원",counts.new,"new"],["정보 입력 대기 (선정자)",counts.info_requested,"info_requested"],["정보 입력 완료",counts.info_submitted,"info_submitted"],
    ].map(([label,value,status])=>`<button class="live-stat${selectedStatus===status?' active':''}" type="button" data-status="${status}" aria-pressed="${selectedStatus===status}" aria-label="${label} ${value}명 보기"><span>${label}</span><strong>${value}명</strong></button>`).join("");
    const q = document.getElementById("live-search").value.trim().toLowerCase();
    const status = document.getElementById("live-status-filter").value;
    const experience = document.getElementById("live-experience-filter").value;
    const sort = document.getElementById("live-experience-sort").value;
    const visible = applicants.filter((a) => (!status || a.status === status) &&
      (!experience || experienceBand(a.experience) === experience) &&
      (!q || `${a.name} ${a.email}`.toLowerCase().includes(q)));
    visible.sort((a, b) => {
      if (sort === "most" || sort === "least") {
        const aRank = experienceRank[experienceBand(a.experience)];
        const bRank = experienceRank[experienceBand(b.experience)];
        if (aRank < 0 && bRank >= 0) return 1;
        if (bRank < 0 && aRank >= 0) return -1;
        const difference = aRank - bRank;
        if (difference) return sort === "most" ? -difference : difference;
      }
      return b.created_at - a.created_at || b.id - a.id;
    });
    if (!visible.some((a) => a.id === currentId)) currentId = visible[0]?.id ?? null;
    document.getElementById("live-rows").innerHTML = visible.length ? visible.map((a)=>`<tr data-id="${a.id}" class="${a.id===currentId?'selected':''}"><td><strong>${esc(a.name)}</strong>${esc(a.email)}</td><td>${esc(a.language_targets)}</td><td>${esc(a.platform)}</td><td>${esc(a.experience)}</td><td><span class="live-badge ${esc(a.status)}">${esc(labels[a.status]||a.status)}</span></td><td>${date(a.created_at)}</td></tr>`).join("") : `<tr><td colspan="6">해당하는 지원자가 없습니다.</td></tr>`;
    detail();
  }
  async function refresh() {
    const result = await api("/api/work/admin/live/applicants");
    applicants = result.applicants;
    emailConfigured = result.email_configured;
    if (!currentId && applicants.length) currentId = applicants[0].id;
    render();
    if (initialStatus) document.querySelector(".live-panel-head").scrollIntoView({block:"start"});
    if (!emailConfigured) msg("선별 메일 발송 설정을 확인해 주세요. 메일이 설정되면 선별 버튼을 사용할 수 있습니다.", true);
  }
  document.getElementById("live-copy-apply").addEventListener("click", async () => {
    await navigator.clipboard.writeText(`${location.origin}/live/apply`);
    msg("공개 신청 링크를 복사했습니다.");
  });
  document.getElementById("live-stats").addEventListener("click", (event) => {
    const card = event.target.closest("button[data-status]");
    if (!card) return;
    document.getElementById("live-status-filter").value = card.dataset.status;
    document.getElementById("live-search").value = "";
    document.getElementById("live-experience-filter").value = "";
    currentId = null;
    render();
    document.querySelector(".live-panel-head").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("live-search").addEventListener("input", render);
  document.getElementById("live-status-filter").addEventListener("change", render);
  document.getElementById("live-experience-filter").addEventListener("change", render);
  document.getElementById("live-experience-sort").addEventListener("change", render);
  document.getElementById("live-rows").addEventListener("click", (event) => {
    const row=event.target.closest("tr[data-id]");
    if (!row) return;
    currentId=Number(row.dataset.id);
    render();
  });
  const dialog=document.getElementById("live-mail-dialog");
  document.getElementById("live-dialog-close").addEventListener("click",()=>dialog.close());
  document.getElementById("live-detail").addEventListener("click", async (event) => {
    const action=event.target.closest("button[data-action]")?.dataset.action;
    if (!action) return;
    try {
      if (action === "select") {
        if (!emailConfigured) throw new Error("메일 발송 설정을 먼저 확인해 주세요.");
        const preview=await api(`/api/work/admin/live/applicants/${currentId}/email-preview`);
        document.getElementById("live-mail-preview").textContent=`To: ${preview.recipient}\nSubject: ${preview.subject}\n\n${preview.body}`;
        dialog.showModal();
      } else if (action === "copy-info-link") {
        const applicant = applicants.find((item) => item.id === currentId);
        if (!applicant?.info_link) throw new Error("유효한 정보 입력 링크가 없습니다.");
        await navigator.clipboard.writeText(applicant.info_link);
        msg("개인별 정보 입력 링크를 복사했습니다.");
      } else {
        await api(`/api/work/admin/live/applicants/${currentId}/status`,"POST",{status:action});
        await refresh();
        msg("상태를 저장했습니다.");
      }
    } catch (error) { msg(error.message,true); }
  });
  document.getElementById("live-select-confirm").addEventListener("click", async (event) => {
    const button=event.target;
    button.disabled=true;
    try {
      await api(`/api/work/admin/live/applicants/${currentId}/select`,"POST",{});
      dialog.close();
      await refresh();
      msg("선별했습니다. 개인별 정보 입력 메일이 발송 대기열에 등록됐습니다.");
    } catch(error) { msg(error.message,true); dialog.close(); }
    finally { button.disabled=false; }
  });
  refresh().catch((error)=>msg(error.message,true));
})();
