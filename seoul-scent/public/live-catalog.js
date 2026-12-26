(() => {
  const tab = document.body.dataset.catalogTab;
  const root = document.getElementById("catalog-root");
  if (!root) return;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  const money = (value) => value === null || value === undefined ? "—" : `₩${Number(value).toLocaleString("ko-KR")}`;
  const badges = { review: "확인 필요", available: "공급 가능", active: "거래 중", inactive: "중지", planned: "배정", shipped: "발송", received: "수령" };
  const badge = (status) => `<span class="catalog-badge ${esc(status)}">${esc(badges[status] || status)}</span>`;
  const message = (value, error = false) => {
    const node = document.getElementById("catalog-message");
    node.textContent = value; node.classList.toggle("error", error);
  };
  async function api(path, method = "GET", data) {
    const response = await fetch(path, {method, credentials:"same-origin", headers:data ? {"Content-Type":"application/json"}:undefined,body:data?JSON.stringify(data):undefined});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "요청을 처리하지 못했습니다.");
    return result;
  }
  let suppliers = [], products = [], hosts = [], assignments = [];
  let query = "", filter = new URLSearchParams(location.search).get("status") || "", secondFilter = "", brandFilter = "", categoryFilter = new URLSearchParams(location.search).get("category") || "", sourceFilter = "", sort = "name", page = 0, hostId = 0, sampleView = "available", showHostList = false;
  const selected = new Set();
  const stats = (items) => `<div class="catalog-summary">${items.map(([name,value,href])=>href
    ? `<a href="${esc(href)}" aria-label="${esc(name)} ${esc(value)} 보기"><span>${esc(name)}</span><strong>${esc(value)}</strong></a>`
    : `<div><span>${esc(name)}</span><strong>${esc(value)}</strong></div>`).join("")}</div>`;
  const opts = (items,current) => items.map(([value,label])=>`<option value="${esc(value)}" ${value===current?'selected':''}>${esc(label)}</option>`).join("");
  const sortRows = (rows, key, direction = 1) => rows.sort((a,b) => {
    const av=a[key],bv=b[key];
    if (typeof av === "number" || typeof bv === "number") return ((av ?? -1)-(bv ?? -1))*direction;
    return String(av ?? "").localeCompare(String(bv ?? ""),"ko")*direction;
  });
  const summary = () => stats([
    ["전체 제품", products.length], ["공급 가능", products.filter((p)=>p.status==="available").length],
    ["공급사 등록",suppliers.length], ["샘플 배정",assignments.length],
  ]);
  const sourceNote = "가격은 원본 파일의 정상가·최저가·공급가를 구분해 표시합니다. 실제 방송 판매가는 별도 확정이 필요합니다.";
  function supplierPage() {
    const counts = new Map(suppliers.map((s)=>[s.id,products.filter((p)=>p.supplier_id===s.id).length]));
    let rows=suppliers.filter((s)=>(!filter || s.status===filter) && (!query || `${s.name} ${s.contact_name} ${s.representative_name} ${s.email}`.toLowerCase().includes(query)));
    if (sort==="count") rows.sort((a,b)=>(counts.get(b.id)-counts.get(a.id)) || a.name.localeCompare(b.name,"ko"));
    else sortRows(rows,sort,sort==="updated_at"?-1:1);
    root.innerHTML = `${stats([["등록 공급사",suppliers.length],["거래 중",suppliers.filter((s)=>s.status==="active").length],["정보 확인 필요",suppliers.filter((s)=>s.status==="review").length],["공급사 미지정 제품",products.filter((p)=>!p.supplier_id).length]])}
      <section class="catalog-panel"><div class="catalog-panel-head"><h2>공급사 목록</h2><div class="catalog-actions"><button class="catalog-primary" data-action="supplier-new">+ 공급사 추가</button></div></div>
      <div class="catalog-filters"><input id="catalog-search" placeholder="공급사·담당자 검색" value="${esc(query)}"><select id="catalog-filter">${opts([["","전체 상태"],["review","정보 확인 필요"],["active","거래 중"],["inactive","중지"]],filter)}</select><select id="catalog-sort">${opts([["name","이름순"],["representative_name","대표자순"],["count","제품 많은 순"],["status","상태순"],["updated_at","최근 수정순"]],sort)}</select></div>
      <div class="catalog-table-wrap"><table class="catalog-table"><thead><tr><th>공급사</th><th>담당자·대표자</th><th>연락처</th><th>연결 제품</th><th>상태</th></tr></thead><tbody>${rows.length?rows.map((s)=>`<tr data-id="${s.id}"><td><strong>${esc(s.name)}</strong>${s.address?`<small>${esc(s.address)}</small>`:''}</td><td>${esc(s.contact_name||"—")}${s.contact_title?`<small>${esc(s.contact_title)}</small>`:''}${s.representative_name?`<small>대표자 ${esc(s.representative_name)}</small>`:''}</td><td>${esc(s.email||s.phone||"—")}${s.phone&&s.email?`<small>${esc(s.phone)}</small>`:''}</td><td>${counts.get(s.id)}개</td><td>${badge(s.status)}</td></tr>`).join(""):`<tr><td class="catalog-empty" colspan="5">등록된 공급사가 없습니다. 제품의 브랜드와 실제 공급사를 확인한 뒤 연결해 주세요.</td></tr>`}</tbody></table></div></section><p class="catalog-note">브랜드명과 실제 공급사를 구분해 관리합니다. 업체 행을 누르면 담당자, 대표자, 연락처를 수정할 수 있습니다.</p>`;
  }
  function filteredProducts(onlyAvailable = false) {
    const q=query.toLowerCase();
    const rows=products.filter((p)=>(!onlyAvailable || p.status==="available") && (!filter || p.status===filter) && (!brandFilter || p.brand===brandFilter) && (!categoryFilter || p.category===categoryFilter) && (!sourceFilter || p.source_key.startsWith(`${sourceFilter}:`)) && (!secondFilter || (secondFilter==="none" ? !p.supplier_id : String(p.supplier_id)===secondFilter)) &&
      (!q || `${p.name} ${p.name_en} ${p.brand} ${p.barcode} ${p.source_label} ${p.category}`.toLowerCase().includes(q)));
    if (sort==="newest") rows.sort((a,b)=>b.id-a.id);
    else if (sort==="margin") rows.sort((a,b)=>((b.retail_price??0)-(b.supply_price??0))-((a.retail_price??0)-(a.supply_price??0)));
    else if (["retail_price","lowest_price","supply_price","stock_qty"].includes(sort)) sortRows(rows,sort,-1);
    else sortRows(rows,sort);
    return rows;
  }
  const productFilters = () => `<div class="catalog-filters"><input id="catalog-search" placeholder="제품·브랜드·바코드·원본 검색" value="${esc(query)}">
    <select id="catalog-filter">${opts([["","전체 상태"],["review","확인 필요"],["available","공급 가능"],["inactive","중지"]],filter)}</select>
    <select id="catalog-category">${opts([["","전체 분류"],...([...new Set(products.map((p)=>p.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ko")).map((name)=>[name,name]))],categoryFilter)}</select>
    <select id="catalog-source">${opts([["","전체 원본"],["brand-supply","브랜드 공급리스트"],["proposal-2026-11-27","상품제안리스트"],["integrated-2026-12-03","통합상품리스트"],["groupbuy","공구 상품리스트"],["manual","수동 등록"]],sourceFilter)}</select>
    <select id="catalog-brand">${opts([["","전체 브랜드"],...([...new Set(products.map((p)=>p.brand).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ko")).map((name)=>[name,name]))],brandFilter)}</select>
    <select id="catalog-second">${opts([["","전체 공급사"],["none","공급사 미지정"],...suppliers.map((s)=>[String(s.id),s.name])],secondFilter)}</select>
    <select id="catalog-sort">${opts([["name","제품명순"],["brand","브랜드순"],["source_label","원본순"],["retail_price","정상가 높은 순"],["lowest_price","최저가 높은 순"],["supply_price","공급가 높은 순"],["margin","가격 차이 큰 순"],["stock_qty","재고 많은 순"],["newest","최근 등록순"]],sort)}</select></div>`;
  function productPage() {
    const rows=filteredProducts(), shown=rows.slice(page*50,(page+1)*50);
    root.innerHTML = `${summary()}<section class="catalog-panel"><div class="catalog-panel-head"><h2>공급제품 목록 <small>· ${rows.length}개</small></h2><div class="catalog-actions"><select id="catalog-bulk-status" aria-label="선택 제품 상태"><option value="">선택 제품 상태 변경</option><option value="review">확인 필요</option><option value="available">공급 가능</option><option value="inactive">중지</option></select><button data-action="bulk">적용</button><button class="catalog-primary" data-action="product-new">+ 제품 추가</button></div></div>${productFilters()}
    <div class="catalog-table-wrap"><table class="catalog-table products"><thead><tr><th>선택</th><th>제품 / 원본</th><th>브랜드·공급사</th><th>정상가</th><th>공급가</th><th>재고</th><th>상태</th></tr></thead><tbody>${shown.length?shown.map((p)=>`<tr data-id="${p.id}"><td><input class="catalog-check" type="checkbox" data-id="${p.id}" aria-label="${esc(p.name)} 선택" ${selected.has(p.id)?'checked':''}></td><td><strong>${esc(p.name)}</strong><small>${esc(p.name_en||p.category||p.volume)} · ${esc(p.source_label)}</small></td><td>${esc(p.brand||"—")}<small>${esc(p.supplier_name||"공급사 미지정")}</small></td><td>${money(p.retail_price)}${p.lowest_price!==null?`<small>최저 ${money(p.lowest_price)}</small>`:''}</td><td>${money(p.supply_price)}</td><td>${p.stock_qty??"—"}</td><td>${badge(p.status)}</td></tr>`).join(""):`<tr><td class="catalog-empty" colspan="7">검색 조건에 맞는 제품이 없습니다.</td></tr>`}</tbody></table></div>
    <div class="catalog-footer"><span>${rows.length}개 중 ${rows.length?`${page*50+1}–${Math.min((page+1)*50,rows.length)}`:'0'}개 · ${selected.size}개 선택</span><div><button data-action="prev" ${page===0?'disabled':''}>이전</button> <button data-action="next" ${(page+1)*50>=rows.length?'disabled':''}>다음</button></div></div></section><p class="catalog-note">${sourceNote} 엑셀 원본의 사진은 아직 연결하지 않았습니다.</p>`;
  }
  function samplePage() {
    const host=hosts.find((h)=>h.id===hostId), current=assignments.filter((a)=>a.applicant_id===hostId);
    const visible=products.filter((p)=>(sampleView==="all"||p.status==="available") && (!query || `${p.name} ${p.brand}`.toLowerCase().includes(query)));
    sortRows(visible,sort==="brand"?"brand":"name");
    const rows=visible.slice(page*50,(page+1)*50);
    root.innerHTML = `${stats([["배정 가능 호스트",hosts.length,"#catalog-host-list"],["배정 진행 호스트",new Set(assignments.map((a)=>a.applicant_id)).size,"#catalog-host"],["공급 가능 제품",products.filter((p)=>p.status==="available").length,"#catalog-available-products"],["배정된 샘플",assignments.length,"#catalog-assigned"]])}
    ${showHostList?`<section class="catalog-panel catalog-host-list" id="catalog-host-list"><div class="catalog-panel-head"><h2>배정 가능 호스트 · ${hosts.length}명</h2><button type="button" class="catalog-secondary" data-action="hide-hosts">닫기</button></div><div class="catalog-host-grid">${hosts.map((h)=>`<button type="button" data-host-id="${h.id}" class="${h.id===hostId?'active':''}" aria-pressed="${h.id===hostId}"><strong>${esc(h.name)}</strong><small>정보 입력 완료 · 샘플 ${assignments.filter((a)=>a.applicant_id===h.id).length}개 배정</small></button>`).join("")||'<p class="catalog-empty">정보 입력을 완료한 호스트가 없습니다.</p>'}</div></section>`:''}
    <div class="catalog-layout"><section class="catalog-panel" id="catalog-available-products"><div class="catalog-panel-head"><h2>배정할 제품</h2><small>호스트당 최대 ${host?.sample_limit||10}개</small></div><div class="catalog-filters"><input id="catalog-search" placeholder="제품·브랜드 검색" value="${esc(query)}"><select id="catalog-sample-view">${opts([["available","공급 가능 제품"],["all","전체 제품 · 확인 필요 포함"]],sampleView)}</select><select id="catalog-sort">${opts([["name","제품명순"],["brand","브랜드순"]],sort)}</select></div><div class="catalog-table-wrap"><table class="catalog-table"><thead><tr><th>선택</th><th>제품</th><th>브랜드</th><th>공급가</th><th>상태</th></tr></thead><tbody>${rows.length?rows.map((p)=>`<tr data-id="${p.id}"><td><input class="catalog-check" type="checkbox" data-id="${p.id}" ${selected.has(p.id)?'checked':''} ${p.status!=="available"?'disabled':''}></td><td><strong>${esc(p.name)}</strong></td><td>${esc(p.brand||"—")}</td><td>${money(p.supply_price)}</td><td>${badge(p.status)}</td></tr>`).join(""):`<tr><td class="catalog-empty" colspan="5">현재 공급 가능 제품이 없습니다. 전체 제품을 선택하면 확인 대기 제품을 이 화면에서 볼 수 있습니다.</td></tr>`}</tbody></table></div><div class="catalog-footer"><span>${visible.length}개 중 ${visible.length?`${page*50+1}–${Math.min((page+1)*50,visible.length)}`:'0'}개</span><div><button data-action="prev" ${page===0?'disabled':''}>이전</button> <button data-action="next" ${(page+1)*50>=visible.length?'disabled':''}>다음</button></div></div></section>
    <section class="catalog-panel catalog-side"><h3>호스트별 샘플 배정</h3><select class="catalog-host-select" id="catalog-host"><option value="">호스트 선택</option>${hosts.map((h)=>`<option value="${h.id}" ${h.id===hostId?'selected':''}>${esc(h.name)} · 정보 입력 완료</option>`).join("")}</select>
    <p>${host?`${esc(host.name)} · ${selected.size}/${host.sample_limit||10}개 선택`:'정보 입력이 완료된 호스트를 선택해 주세요.'}</p><div class="catalog-assigned" id="catalog-assigned">${current.length?`<ul>${current.map((a)=>{const p=products.find((x)=>x.id===a.product_id);return `<li><span>${esc(p?.name||'삭제된 제품')}</span><select class="catalog-sample-status" data-product="${a.product_id}">${opts([["planned","배정"],["shipped","발송"],["received","수령"]],a.status)}</select></li>`}).join("")}</ul>`:'배정된 제품이 없습니다.'}</div><button class="catalog-primary" data-action="assign" ${!host?'disabled':''}>선택한 제품 배정 저장</button><p class="catalog-note">발송·수령 상태도 이곳에서 바꿀 수 있습니다. 이미 발송한 제품은 배정에서 제거할 수 없습니다.</p></section></div>`;
  }
  function render() { if (tab==="suppliers") supplierPage(); else if (tab==="samples") samplePage(); else productPage(); }
  async function refresh() {
    const catalog=await api("/api/work/admin/live/catalog"); suppliers=catalog.suppliers; products=catalog.products;
    if (tab==="samples") {
      const sample=await api("/api/work/admin/live/samples"); hosts=sample.hosts; assignments=sample.assignments;
      if (!hostId || !hosts.some((h)=>h.id===hostId)) hostId=hosts[0]?.id||0;
      selected.clear(); for (const a of assignments) if (a.applicant_id===hostId) selected.add(a.product_id);
    }
    render();
    if (location.hash && tab==="samples") document.querySelector(location.hash)?.scrollIntoView({block:"center"});
  }
  const supplierFields = ["name","contact_name","representative_name","contact_title","email","phone","landline","fax","website","address","notes"];
  const productFields = ["name","name_en","name_zh","live_price","shipping_fee","description_en","description_zh","brand","category","barcode","volume","retail_price","lowest_price","supply_price","stock_qty","product_url","supplier_id","status"];
  function dialog(type,id=0) {
    const item=type==="supplier"?suppliers.find((s)=>s.id===id):products.find((p)=>p.id===id);
    const form=type==="supplier" ? `<label>공급사명<input name="name" required maxlength="120"></label><label>상태<select name="status">${opts([["review","정보 확인 필요"],["active","거래 중"],["inactive","중지"]],item?.status||"review")}</select></label><label>담당자<input name="contact_name" maxlength="100"></label><label>직책<input name="contact_title" maxlength="120"></label><label>대표자<input name="representative_name" maxlength="100"></label><label>휴대전화<input name="phone" maxlength="50"></label><label>이메일<input name="email" type="email" maxlength="254"></label><label>대표전화<input name="landline" maxlength="50"></label><label>팩스<input name="fax" maxlength="50"></label><label>홈페이지<input name="website" type="url" maxlength="1000"></label><label class="wide">주소<input name="address" maxlength="300"></label><label class="wide">메모<textarea name="notes" maxlength="1000"></textarea></label>`
      : `<label class="wide">제품명<input name="name" required maxlength="250"></label><label class="wide">영문 제품명<input name="name_en" maxlength="250"></label><label class="wide">중문 제품명<input name="name_zh" maxlength="250"></label><label class="wide">영문 상품 소개<textarea name="description_en" maxlength="2000"></textarea></label><label class="wide">중문 상품 소개<textarea name="description_zh" maxlength="2000"></textarea></label><label class="wide">판매 옵션 (한 줄에 하나)<textarea name="options_text" maxlength="2000" placeholder="Default\nLarge"></textarea></label><label>브랜드<input name="brand" maxlength="120"></label><label>공급사<select name="supplier_id">${opts([["","공급사 미지정"],...suppliers.map((s)=>[String(s.id),s.name])],String(item?.supplier_id||""))}</select></label><label>분류<input name="category" maxlength="80"></label><label>용량·옵션<input name="volume" maxlength="80"></label><label>바코드<input name="barcode" maxlength="60"></label><label>재고<input name="stock_qty" inputmode="numeric"></label><label>정상가 (원)<input name="retail_price" inputmode="numeric"></label><label>라이브 판매가 (원)<input name="live_price" inputmode="numeric"></label><label>배송비 (원·무료면 0)<input name="shipping_fee" inputmode="numeric"></label><label>최저가 (원)<input name="lowest_price" inputmode="numeric"></label><label>공급가 (원)<input name="supply_price" inputmode="numeric"></label><label>상태<select name="status">${opts([["review","확인 필요"],["available","공급 가능"],["inactive","중지"]],item?.status||"review")}</select></label><label class="wide">상품 링크<input name="product_url" type="url" maxlength="1000"></label>`;
    const modal=document.createElement("dialog");modal.className="catalog-dialog";
    modal.innerHTML=`<div class="live-dialog-head"><h2>${id?'수정':'추가'} · ${type==='supplier'?'공급사':'제품'}</h2><button type="button" data-close aria-label="닫기">×</button></div>${item?.source_label?`<p class="catalog-note">원본: ${esc(item.source_label)}</p>`:''}<form class="catalog-form">${form}<div class="catalog-form-foot wide"><button type="button" class="catalog-secondary" data-close>취소</button><button class="catalog-primary" type="submit">저장</button></div></form>`;
    document.body.append(modal);modal.querySelectorAll("[data-close]").forEach((button)=>button.addEventListener("click",()=>modal.close()));modal.addEventListener("close",()=>modal.remove(),{once:true});
    if (item) for (const key of type==="supplier"?supplierFields:productFields) if (modal.querySelector(`[name="${key}"]`)) modal.querySelector(`[name="${key}"]`).value=item[key]??"";
    if (item && type==="product") { try {modal.querySelector("[name=options_text]").value=JSON.parse(item.options_json||"[]").join("\n");} catch {} }
    modal.querySelector("form").addEventListener("submit",async(event)=>{
      event.preventDefault(); const button=modal.querySelector("button[type=submit]");button.disabled=true;
      const data=Object.fromEntries(new FormData(event.target));
      try {
        await api(`/api/work/admin/live/${type==='supplier'?'suppliers':'products'}${id?`/${id}`:''}`,id?'PATCH':'POST',data);
        modal.close();await refresh();message("저장했습니다.");
      } catch(error) {message(error.message,true);button.disabled=false;}
    });
    modal.showModal();
  }
  root.addEventListener("input",(event)=>{
    if (event.target.id==="catalog-search") {const start=event.target.selectionStart;query=event.target.value.toLowerCase();page=0;render();const input=document.getElementById("catalog-search");input.focus();input.setSelectionRange(start,start);}
  });
  root.addEventListener("change",async(event)=>{
    const node=event.target;
    if (node.id==="catalog-filter") {filter=node.value;page=0;render();}
    else if (node.id==="catalog-second") {secondFilter=node.value;page=0;render();}
    else if (node.id==="catalog-brand") {brandFilter=node.value;page=0;render();}
    else if (node.id==="catalog-category") {categoryFilter=node.value;page=0;render();}
    else if (node.id==="catalog-source") {sourceFilter=node.value;page=0;render();}
    else if (node.id==="catalog-sort") {sort=node.value;page=0;render();}
    else if (node.id==="catalog-sample-view") {sampleView=node.value;page=0;render();}
    else if (node.id==="catalog-host") {hostId=Number(node.value);selected.clear();for(const a of assignments)if(a.applicant_id===hostId)selected.add(a.product_id);render();}
    else if (node.classList.contains("catalog-check")) {node.checked?selected.add(Number(node.dataset.id)):selected.delete(Number(node.dataset.id));if(tab==="samples"&&selected.size>(hosts.find(h=>h.id===hostId)?.sample_limit||10)){selected.delete(Number(node.dataset.id));message(`호스트당 최대 ${hosts.find(h=>h.id===hostId)?.sample_limit||10}개 제품을 선택할 수 있습니다.`,true);}render();}
    else if (node.classList.contains("catalog-sample-status")) {
      try {await api(`/api/work/admin/live/samples/${hostId}/${node.dataset.product}`,'PATCH',{status:node.value});await refresh();message("샘플 상태를 저장했습니다.");}
      catch(error){message(error.message,true);await refresh();}
    }
  });
  root.addEventListener("click",async(event)=>{
    if (event.target.closest('a[href="#catalog-host-list"]')) {
      event.preventDefault(); showHostList=true; render();
      document.getElementById("catalog-host-list").scrollIntoView({behavior:"smooth",block:"start"});
      return;
    }
    const hostButton=event.target.closest("button[data-host-id]");
    if (hostButton) {
      hostId=Number(hostButton.dataset.hostId); selected.clear();
      for (const a of assignments) if (a.applicant_id===hostId) selected.add(a.product_id);
      render(); document.getElementById("catalog-host").scrollIntoView({behavior:"smooth",block:"center"});
      return;
    }
    if (event.target.closest('a[href="#catalog-available-products"]')) {
      event.preventDefault(); sampleView="available"; page=0; render();
      document.getElementById("catalog-available-products").scrollIntoView({behavior:"smooth",block:"start"});
      return;
    }
    const action=event.target.closest("[data-action]")?.dataset.action;
    const row=event.target.closest("tr[data-id]");
    if (!action && row && tab!=="samples" && !event.target.closest("input")) return dialog(tab==="suppliers"?"supplier":"product",Number(row.dataset.id));
    try {
      if (action==="supplier-new") dialog("supplier");
      else if (action==="product-new") dialog("product");
      else if (action==="hide-hosts") {showHostList=false;render();}
      else if (action==="prev"||action==="next") {page+=action==="prev"?-1:1;render();}
      else if (action==="bulk") {const status=document.getElementById("catalog-bulk-status").value;if(!status||!selected.size)throw Error("제품과 변경할 상태를 선택해 주세요.");const result=await api('/api/work/admin/live/products/bulk','POST',{ids:[...selected],status});selected.clear();await refresh();message(`${result.changed}개 제품 상태를 변경했습니다.`);}
      else if (action==="assign") {if(!hostId)throw Error("호스트를 선택해 주세요.");await api(`/api/work/admin/live/samples/${hostId}`,'PUT',{product_ids:[...selected]});await refresh();message("호스트 제품 배정을 저장했습니다.");}
    } catch(error){message(error.message,true);}
  });
  refresh().catch((error)=>message(error.message,true));
})();
