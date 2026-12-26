(() => {
  const root = document.getElementById("commerce-root");
  if (!root) return;
  const tab = document.body.dataset.commerceTab;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const money = (value) => `₩${Math.floor(Number(value || 0)).toLocaleString("ko-KR")}`;
  const api = async (path, method = "GET", body) => {
    const response = await fetch(path, { method, credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Unable to load data.");
    return data;
  };
  const note = (value, error = false) => {
    const node = document.getElementById("commerce-message");
    if (node) { node.textContent = value; node.classList.toggle("error", error); }
  };
  const copy = async (value) => { await navigator.clipboard.writeText(value); note("링크를 복사했습니다."); };
  const photoDataUrl = async (file) => {
    if (file.size > 10_000_000) throw new Error("Photo must be under 10 MB.");
    const bitmap = await createImageBitmap(file), size = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 256;
    canvas.getContext("2d").drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 256, 256);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.82);
  };
  const tierPrice = (product, quantity) => { let price = product.live_price; for (const tier of JSON.parse(product.quantity_tiers_json || '[]')) if (quantity >= tier.min_qty) price = tier.unit_price; return price; };
  const productPhotoData = async file => { const bitmap=await createImageBitmap(file),scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas.toDataURL('image/jpeg',0.88); };
  const labels = {
    en: { shop: "Live Shop", host: "Hosted by", preview: "Preview store · checkout is not open yet", products: "Products", empty: "Products are being prepared.", price: "Live price", stock: "Stock", option: "Option", choose: "Choose an option", quantity: "Quantity", checkout: "Checkout opens after payment approval", details: "Product details", sampleCatalog: "Sample catalog preview", sampleNotice: "Example cosmetics only. Products and prices for this host are not confirmed.", pricePending: "Price to be confirmed", policies: "Shipping, exchange and refund policies will appear before checkout opens.", home: "Seoul Scent", sales: "Paid sales", orders: "Paid orders", commission: "Estimated host share", link: "Your share link", private: "Private host dashboard · keep this URL to yourself", note: "Cancelled and refunded orders are excluded. Final settlement follows the signed agreement." },
    ko: { shop: "라이브 스토어", host: "호스트", preview: "미리보기 · 결제는 아직 열리지 않았습니다", products: "주문 가능 제품", empty: "제품을 준비하고 있습니다.", price: "라이브 판매가", stock: "재고", option: "옵션", choose: "옵션 선택", quantity: "수량", checkout: "PG 승인 후 결제가 열립니다", details: "상품 상세", sampleCatalog: "예시 상품 카탈로그", sampleNotice: "아직 이 호스트에게 배정·가격 확정되지 않은 예시 화장품입니다.", pricePending: "판매가 확정 전", policies: "배송·교환·환불 정책은 결제 오픈 전에 표시됩니다.", home: "서울센트", sales: "결제 완료 매출", orders: "결제 완료 주문", commission: "예상 호스트 수익", link: "내 공유 링크", private: "호스트 전용 비공개 화면 · 이 주소를 공유하지 마세요", note: "취소·환불 주문은 제외됩니다. 실제 정산은 계약 조건에 따릅니다." },
    zh: { shop: "直播商店", host: "主播", preview: "预览商店 · 暂未开放支付", products: "商品", empty: "商品准备中。", price: "直播价格", stock: "库存", option: "选项", choose: "选择选项", quantity: "数量", checkout: "支付审核后开放结算", details: "商品详情", sampleCatalog: "示例商品目录", sampleNotice: "这些是示例化妆品，尚未分配给该主播或确认售价。", pricePending: "售价待定", policies: "配送、换货和退款政策将在结算开放前显示。", home: "Seoul Scent", sales: "已付款销售额", orders: "已付款订单", commission: "预计主播分成", link: "分享链接", private: "主播专属私密页面 · 请勿分享此地址", note: "取消和退款订单不计入。最终结算以签署协议为准。" },
  };
  const footer = `<footer class="commerce-legal"><strong>위세임(WESAME) · SEOUL SCENT</strong><span>대표 김은총 · 사업자등록번호 292-24-00401 · 통신판매업 신고번호 2021-서울강서-1381</span><span>경기도 화성시 병점구 효행로 1068, 6층 J213호(병점동, 리더스프라자)</span><span>고객센터: <a href="mailto:hosannagod@gmail.com">hosannagod@gmail.com</a></span></footer>`;
  const checkoutWords = {
    ko: { buy: "계좌이체로 주문", title: "주문 정보", name: "수령인 이름", phone: "연락처", email: "이메일", postal: "우편번호", address: "배송 주소", detail: "상세 주소 (선택)", depositor: "입금자명", agree: "주문 상품·금액·배송 정보를 확인했으며, 계좌이체 입금 확인 후 발송되는 데 동의합니다.", submit: "입금 대기 주문 접수", fee: "배송비 0원", help: "주문 후 우리은행 계좌가 표시됩니다. 입금자명은 주문자명과 같아야 합니다. 주문자명으로 정확한 금액을 이체해 주세요. 주문 신청 후 입금까지 완료해 주세요. 입금액과 입금자명을 실제 은행 내역과 대조한 뒤 문자와 이메일로 주문 확정 안내를 보내드립니다. 주문·배송·취소 문의: hosannagod@gmail.com", choose: "옵션을 선택해 주세요." },
    en: { buy: "Order by bank transfer", title: "Order details", name: "Recipient name", phone: "Phone number", email: "Email", postal: "Postal code", address: "Shipping address in Korea", detail: "Address details (optional)", depositor: "Depositor name", agree: "I confirm the items, amount and delivery details. My order will ship after the bank deposit is verified.", submit: "Place order · awaiting transfer", fee: "Shipping ₩0", help: "Woori Bank details appear after you place the order. Transfer the exact amount using the depositor name on your order. Please complete your order and bank transfer. After verifying the deposit name and amount, we will send your order confirmation by text message and email. Order, delivery or cancellation questions: hosannagod@gmail.com", choose: "Please choose an option." },
    zh: { buy: "银行转账下单", title: "订单信息", name: "收件人姓名", phone: "联系电话", email: "邮箱", postal: "邮编", address: "韩国收货地址", detail: "详细地址（选填）", depositor: "汇款人姓名", agree: "我已确认商品、金额和收货信息，并同意银行入账确认后发货。", submit: "提交订单 · 等待转账", fee: "运费 ₩0", help: "下单后显示友利银行收款账号。请使用订单中填写的汇款人姓名转入准确金额；请完成下单及转账。核对实际入账金额和姓名后，我们将通过短信和电子邮件发送订单确认。订单、配送或取消咨询：hosannagod@gmail.com", choose: "请选择商品选项。" },
  };
  if (tab === "index") {
    let language = "en";
    const words = {
      en: { title: "Private Live Shops", sub: "Each host has a private invitation link. Ask your host for their shop link.", notice: "Host shops are not listed here." },
      ko: { title: "개별 라이브 스토어", sub: "호스트에게 받은 전용 링크로만 판매 페이지에 접속할 수 있습니다.", notice: "이 페이지에는 호스트 목록을 공개하지 않습니다." },
      zh: { title: "专属直播商店", sub: "请通过主播提供的专属链接进入商店。", notice: "此页面不公开主播商店列表。" },
    };
    const render = () => { const t = words[language]; root.innerHTML = `<header class="commerce-public-header"><a href="/">SEOUL SCENT<small>Live Shop</small></a><select id="commerce-language" aria-label="Language"><option value="en" ${language === "en" ? "selected" : ""}>English</option><option value="ko" ${language === "ko" ? "selected" : ""}>한국어</option><option value="zh" ${language === "zh" ? "selected" : ""}>中文</option></select></header><section class="commerce-hero"><p>SEOUL SCENT · CREATOR COMMERCE</p><h1>${esc(t.title)}</h1><span>${esc(t.sub)}</span></section><div class="commerce-banner">${esc(t.notice)}</div>${footer}`; document.getElementById("commerce-language").onchange = (event) => { language = event.target.value; sessionStorage.setItem("seoul-live-language",language); render(); }; };
    render(); return;
  }
  if (tab === "shop") {
    let language = sessionStorage.getItem("seoul-live-language") || "en", data, selected = false, checkoutDraft = {};
    const cart = new Map();
    const cartKey = `seoul-live-cart:${document.body.dataset.ref}`;
    const saveCart = () => { try { sessionStorage.setItem(cartKey, JSON.stringify([...cart.values()].map(({ product, option_name, quantity }) => ({ product_id: product.id, option_name, quantity })))); } catch {} };
    const restoreCart = () => {
      try {
        const saved = JSON.parse(sessionStorage.getItem(cartKey) || "[]");
        if (!Array.isArray(saved)) return;
        for (const item of saved) {
          const product = data.products.find((p) => p.id === item.product_id);
          if (!product || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) continue;
          let options = []; try { options = JSON.parse(product.options_json || "[]"); } catch {}
          const option = typeof item.option_name === "string" ? item.option_name : "";
          if (options.length ? !options.includes(option) : !!option) continue;
          const key = `${product.id}:${option}`;
          cart.set(key, { key, product, option_name: option, quantity: item.quantity });
        }
      } catch {}
      saveCart();
    };
    const cartWords = { en: { title: "Cart", add: "Add to cart", empty: "Your cart is empty.", remove: "Remove", checkout: "Continue to checkout", continueShopping: "Continue shopping" }, ko: { title: "장바구니", add: "장바구니 담기", empty: "장바구니가 비었습니다.", remove: "삭제", checkout: "결제하러 가기", continueShopping: "제품 더 둘러보기" }, zh: { title: "购物车", add: "加入购物车", empty: "购物车为空。", remove: "移除", checkout: "去结算", continueShopping: "继续选购" } };
    const cartItems = () => [...cart.values()];
    const itemPrice = item => tierPrice(item.product, cartItems().filter(line => line.product.id === item.product.id).reduce((sum,line)=>sum+line.quantity,0));
    const normalizeBundles=()=>{for(const bundle of data.products||[]){const parts=JSON.parse(bundle.bundle_components_json||'[]');if(parts.length<2)continue;const lines=parts.map(id=>cart.get(`${id}:`));if(lines.some(line=>!line))continue;const count=Math.min(...lines.map(line=>line.quantity));const key=`${bundle.id}:`,existing=cart.get(key);if(count+(existing?.quantity||0)>20)continue;for(const line of lines){line.quantity-=count;if(!line.quantity)cart.delete(line.key);}if(existing)existing.quantity+=count;else cart.set(key,{key,product:bundle,option_name:'',quantity:count});}};
    const shippingFor = (items) => { const fees = new Map(); for (const item of items) fees.set(item.product.supplier_id, Math.max(fees.get(item.product.supplier_id) || 0, item.product.shipping_fee)); return [...fees.values()].reduce((sum, fee) => sum + fee, 0); };
    const render = () => {
      const t = labels[language];
      const assigned = data.products || [];
      const previewOnly = assigned.length === 0;
      const products = previewOnly ? (data.preview_products || []) : assigned;
      const nameFor = (p) => language === "zh" ? p.name_zh || p.name_en || p.name : language === "en" ? p.name_en || p.name : p.name;
      const productCard = (p) => {
        const gallery=JSON.parse(p.gallery_product_ids_json||'[]').map(id=>products.find(product=>product.id===id)).filter(product=>product?.image_version);
        const art = gallery.length ? `<div class="commerce-product-photo-group">${gallery.map(product=>`<img src="/api/live/product-image/${product.id}?v=${product.image_version}" alt="${esc(nameFor(product))}" loading="lazy">`).join('')}</div>` : p.image_version ? `<img class="commerce-product-photo" src="/api/live/product-image/${p.id}?v=${p.image_version}" alt="${esc(nameFor(p))}" loading="lazy">` : `<div class="commerce-product-art"><span>${esc(p.brand || "SEOUL SCENT")}</span><small>${language === 'ko' ? '제품 사진 준비 중' : 'Product photo coming soon'}</small></div>`;
        const header = `<div class="commerce-product-body"><small>${esc(p.brand)}</small><h3>${esc(nameFor(p))}</h3>`;
        if (previewOnly) return `<article class="commerce-product commerce-preview-product">${art}${header}${p.volume ? `<p class="commerce-description">${esc(p.volume)}</p>` : ""}<strong>${esc(t.pricePending)}</strong></div></article>`;
        let options = []; try { options = JSON.parse(p.options_json || "[]"); } catch {}
        const description = language === "zh" ? p.description_zh || p.description_en : language === "en" ? p.description_en : p.description_ko;
        return `<article class="commerce-product" data-product-card="${p.id}">${art}${header}${p.retail_price>p.live_price?`<small><s>${money(p.retail_price)}</s> · ${Math.round((1-p.live_price/p.retail_price)*100)}% OFF</small>`:""}<strong>${esc(t.price)} ${money(p.live_price)}</strong>${description ? `<details class="commerce-product-details"><summary>${esc(t.details)}</summary><p class="commerce-description">${esc(description)}</p></details>` : ""}${JSON.parse(p.quantity_tiers_json || "[]").length ? `<p class="commerce-price-tiers">${JSON.parse(p.quantity_tiers_json).map(tier=>`${tier.min_qty}${language==='ko'?'개 이상':'+ items'}: ${money(tier.unit_price)} / ${language==='ko'?'개':'each'}`).join("<br>")}</p>` : ""}${!p.brand_direct && p.stock_qty !== null ? `<small>${esc(t.stock)} ${Number(p.stock_qty)}</small>` : ""}${options.length ? `<label>${esc(t.option)}<select data-option><option value="">${esc(t.choose)}</option>${options.map((option) => `<option value="${esc(option)}">${esc(option)}</option>`).join("")}</select></label>` : ""}<label>${esc(t.quantity)}<input data-quantity type="number" value="1" min="1" max="20" ${data.checkout_ready ? "" : "disabled"}></label><button type="button" data-buy="${p.id}" ${data.checkout_ready ? "" : "disabled"}>${esc(data.checkout_ready ? cartWords[language].add : t.checkout)}</button></div></article>`;
      };
      const brandOrder = ["AELURI FORMULA", "LUREN", "RORECO"];
      const brandGroups = new Map();
      for (const product of products) {
        const brand = String(product.brand || "SEOUL SCENT").trim().toUpperCase();
        if (!brandGroups.has(brand)) brandGroups.set(brand, []);
        brandGroups.get(brand).push(product);
      }
      const aeluriRank = product => JSON.parse(product.bundle_components_json || '[]').length >= 3 || /complete balance/i.test(product.name_en || product.name) ? 2 : /duo/i.test(product.name_en || product.name) ? 1 : 0;
      const categoryNames = language === 'ko' ? ['단품', '듀오', '3개 세트'] : language === 'zh' ? ['单品', '双件套', '三件套'] : ['Single products', 'Duos', '3-product set'];
      const cards = [...brandGroups].sort(([a], [b]) => (brandOrder.includes(a) ? brandOrder.indexOf(a) : 99) - (brandOrder.includes(b) ? brandOrder.indexOf(b) : 99)).map(([brand, list]) => {
        const sections = brand === 'AELURI FORMULA' ? [0,1,2].map(rank => {
          const group = list.filter(product => aeluriRank(product) === rank);
          return group.length ? `<div class="commerce-product-category"><h4>${esc(categoryNames[rank])}</h4><div class="commerce-product-grid">${group.map(productCard).join('')}</div></div>` : '';
        }).join('') : `<div class="commerce-product-grid">${list.map(productCard).join('')}</div>`;
        return `<section class="commerce-brand-group" data-brand="${esc(brand)}"><h3 class="commerce-brand-title">${esc(brand)}</h3>${sections}</section>`;
      }).join('');
      const w = checkoutWords[language];
      const policies = data.checkout_settings || {};
      const items = cartItems();
      const shipping = shippingFor(items);
      const total = items.reduce((sum, item) => sum + itemPrice(item) * item.quantity, shipping);
      const cw = cartWords[language];
      const cartPanel = data.checkout_ready ? `<section id="commerce-cart" class="commerce-checkout"><h2>${esc(cw.title)} · ${items.reduce((sum, item) => sum + item.quantity, 0)}</h2>${items.length ? items.map((item) => `<div class="commerce-cart-line"><span><strong>${esc(nameFor(item.product))}</strong>${item.option_name ? `<small>${esc(item.option_name)}</small>` : ""}</span><span>${item.quantity} × ${money(itemPrice(item))}</span><button type="button" data-cart-remove="${esc(item.key)}">${esc(cw.remove)}</button></div>`).join("") : `<p>${esc(cw.empty)}</p>`}${items.length ? `<p>${esc(w.fee.split(" ")[0])} ${money(shipping)}</p><strong>${esc(w.title)} · ${money(total)}</strong><div class="commerce-cart-actions"><button type="button" class="commerce-continue-shopping" data-cart-continue="1">← ${esc(cw.continueShopping)}</button><button type="button" class="commerce-checkout-next" data-cart-checkout="1">${esc(cw.checkout)} →</button></div>` : ""}</section>` : "";
      const form = selected && items.length && data.checkout_ready ? `<section id="commerce-checkout" class="commerce-checkout"><h2>${esc(w.title)}</h2><p>${items.map((item) => `${esc(nameFor(item.product))} × ${item.quantity}`).join(" · ")}</p><p><strong>${money(total)}</strong> · ${esc(w.fee.split(" ")[0])} ${money(shipping)}</p><p>${esc(w.help)}</p><div class="commerce-policy-detail"><h3>${language === "ko" ? "배송 안내" : language === "zh" ? "配送说明" : "Shipping"}</h3><p>${esc(policies[`shipping_${language}`])}</p><h3>${language === "ko" ? "교환·반품 안내" : language === "zh" ? "退换货说明" : "Returns & exchanges"}</h3><p>${esc(policies[`returns_${language}`])}</p><p><a href="mailto:hosannagod@gmail.com">hosannagod@gmail.com</a></p></div><form id="commerce-order-form"><label>${language === "ko" ? "주문자명 (입금자명과 동일)" : "Buyer name (must match depositor)"}<input name="buyer_name" required maxlength="100" autocomplete="name"></label><label>${esc(w.name)}<input name="recipient_name" required maxlength="100" autocomplete="name"></label><label>${esc(w.phone)}<input name="recipient_phone" required inputmode="tel" autocomplete="tel"></label><label>${esc(w.email)}<input name="recipient_email" type="email" required autocomplete="email"></label><label>${esc(w.postal)}<input name="postal_code" required inputmode="numeric" autocomplete="postal-code"></label><label class="wide">${esc(w.address)}<input name="address" required maxlength="300" autocomplete="street-address"></label><label class="wide">${esc(w.detail)}<input name="address_detail" maxlength="150"></label><label>${esc(w.depositor)}<input name="depositor_name" required maxlength="100"></label><label class="wide commerce-agree"><input name="shipping_consent" type="checkbox" required> ${language === "ko" ? "브랜드사의 배송·CS 처리를 위해 주문 상품, 수령인, 연락처, 주소를 해당 브랜드사에 제공하는 데 동의합니다." : "I consent to sharing my ordered items, recipient name, phone and address with the relevant brands for shipping and customer support."}</label><label class="wide commerce-agree"><input name="agreed" type="checkbox" required> ${esc(w.agree)}</label><button type="submit">${esc(w.submit)}</button><p id="commerce-order-error" role="alert"></p></form></section>` : "";
      root.innerHTML = `<header class="commerce-public-header"><a href="/live/store">SEOUL SCENT<small>${esc(t.shop)}</small></a><select id="commerce-language" aria-label="Language"><option value="en" ${language === "en" ? "selected" : ""}>English</option><option value="ko" ${language === "ko" ? "selected" : ""}>한국어</option><option value="zh" ${language === "zh" ? "selected" : ""}>中文</option></select></header><section class="commerce-hero"><p>SEOUL SCENT · CREATOR COMMERCE</p><h1>${esc(t.shop)}</h1><div class="commerce-host-hero">${data.storefront.has_avatar ? `<img src="/api/live/avatar/${esc(data.storefront.ref_code)}" alt="">` : `<span>${esc(data.storefront.host_name.slice(0, 1).toUpperCase())}</span>`}<span>${esc(t.host)} ${esc(data.storefront.host_name)} · ${esc(data.storefront.platform)}</span></div></section><div class="commerce-banner">${esc(data.checkout_ready ? w.buy + " · " + w.help : t.preview)}</div><section class="commerce-products"><h2>${esc(previewOnly && products.length ? t.sampleCatalog : t.products)} · ${products.length}</h2>${previewOnly && products.length ? `<p class="commerce-preview-notice">${esc(t.sampleNotice)}</p>` : ""}${products.length ? `${cards}` : `<p class="commerce-empty">${esc(t.empty)}</p>`}${cartPanel}${form}<p class="commerce-policy">${esc(data.checkout_ready ? w.help : t.policies)}</p></section>${footer}`;
      const checkoutForm=document.getElementById('commerce-order-form');
      if(checkoutForm){for(const field of checkoutForm.elements){if(field.name && checkoutDraft[field.name]!==undefined){if(field.type==='checkbox')field.checked=checkoutDraft[field.name]==='on';else field.value=checkoutDraft[field.name];}}checkoutForm.addEventListener('input',()=>{checkoutDraft=Object.fromEntries(new FormData(checkoutForm));});}
      document.getElementById("commerce-language").onchange = (event) => { language = event.target.value; sessionStorage.setItem("seoul-live-language",language); render(); };
      root.querySelectorAll("[data-buy]").forEach((button) => button.onclick = () => {
        const card = button.closest("[data-product-card]");
        const product = assigned.find((p) => p.id === Number(button.dataset.buy));
        const option = card.querySelector("[data-option]")?.value || "";
        if (card.querySelector("[data-option]") && !option) return alert(w.choose);
        const quantity = Number(card.querySelector("[data-quantity]").value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) return;
        const key = `${product.id}:${option}`;
        const previous = cart.get(key);
        cart.set(key, { key, product, option_name: option, quantity: Math.min(20, (previous?.quantity || 0) + quantity) });
        selected = false; normalizeBundles(); saveCart(); render();
        document.getElementById("commerce-cart")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      root.querySelectorAll("[data-cart-remove]").forEach((button) => button.onclick = () => { cart.delete(button.dataset.cartRemove); selected = false; normalizeBundles(); saveCart(); render(); document.getElementById("commerce-cart")?.scrollIntoView({ block: "start" }); });
      root.querySelector("[data-cart-continue]")?.addEventListener("click", () => { selected = false; render(); document.querySelector(".commerce-product-grid")?.scrollIntoView({ behavior: "smooth", block: "start" }); });
      root.querySelector("[data-cart-checkout]")?.addEventListener("click", () => { selected = true; render(); document.getElementById("commerce-checkout")?.scrollIntoView({ behavior: "smooth", block: "start" }); });
      document.querySelector('[name="buyer_name"]')?.addEventListener('input',event=>{document.querySelector('[name="depositor_name"]').value=event.target.value;});
      document.getElementById("commerce-order-form")?.addEventListener("submit", async (event) => {
        event.preventDefault(); const button = event.target.querySelector("button[type=submit]"); button.disabled = true;
        const values = Object.fromEntries(new FormData(event.target));
        if (values.buyer_name.trim() !== values.depositor_name.trim()) { document.getElementById("commerce-order-error").textContent = language === "ko" ? "입금자명과 주문자명은 같아야 합니다." : "The depositor name must match the buyer name."; button.disabled=false; return; }
        try {
          const order = await api(`/api/live/store/${document.body.dataset.ref}/orders`, "POST", { ...values, agreed: values.agreed === "on", shipping_consent: values.shipping_consent === "on", items: cartItems().map((item) => ({ product_id: item.product.id, option_name: item.option_name, quantity: item.quantity })) });
          cart.clear(); saveCart(); location.href = order.status_url;
        } catch (error) { document.getElementById("commerce-order-error").textContent = error.message; button.disabled = false; }
      });
    };
    api(`/api/live/store/${document.body.dataset.ref}`).then((value) => { data = value; restoreCart(); normalizeBundles(); saveCart(); render(); }).catch(() => { root.innerHTML = `<p class="commerce-empty">Store unavailable.</p>`; });
    return;
  }
  if (tab === "receipt" || tab === "receipt-preview") {
    let language=sessionStorage.getItem('seoul-live-language')||'en',receiptData;
    const renderReceipt = ({order,bank},preview=false)=>{
      const ko=language==='ko',paid=order.payment_status==='paid',cancelled=order.payment_status==='cancelled';
      const title=preview?(ko?'계좌이체 미리보기':'Bank transfer preview'):paid?(ko?'입금 확인 완료':'Payment confirmed'):cancelled?(ko?'주문 취소':'Order cancelled'):(ko?'입금 대기':'Awaiting bank transfer');
      root.innerHTML=`<header class="commerce-public-header"><a href="/live/store">SEOUL SCENT<small>${ko?'주문 확인':'Order receipt'}</small></a><select id="receipt-language"><option value="en" ${ko?'':'selected'}>English</option><option value="ko" ${ko?'selected':''}>한국어</option></select></header><section class="commerce-hero"><p>SEOUL SCENT</p><h1>${title}</h1><p>${esc(order.host_name)}</p></section>${preview?`<div class="commerce-banner">${ko?'체험 화면입니다. 입금하지 마세요.':'Preview only. Do not transfer money.'}</div>`:''}<section class="commerce-receipt"><p>${ko?'주문번호':'Order number'}</p><h2>${esc(order.order_code)}</h2><div class="commerce-receipt-lines">${(order.items?.length?order.items:[{product_name:order.product_name,quantity:order.quantity,unit_price:order.total_amount}]).map(item=>`<p>${esc(!ko&&item.name_en?item.name_en:item.product_name)} × ${item.quantity}<strong>${money(item.unit_price*item.quantity)}</strong></p>${item.tracking_number?`<p>${esc(item.carrier)} · ${esc(item.tracking_number)}</p>`:''}`).join('')}<p>${ko?'배송비':'Shipping'} <strong>${money(order.shipping_fee)}</strong></p></div><strong>${money(order.total_amount)}</strong>${bank?`<div class="commerce-bank"><h3>${ko?'계좌이체 안내':'Bank transfer details'}</h3><p>${ko?'우리은행':'Woori Bank'} · ${ko?'위세임, 김은총':'WESAME · Kim Eun Chong'}</p><strong>${esc(bank.account)}</strong><p>${ko?'입금 금액':'Transfer amount'}: ${money(order.total_amount)}</p><p>${ko?'주문자명 / 입금자명':'Buyer / depositor name'}: ${esc(order.buyer_name||order.depositor_name)}</p><p>${ko?'입금자명은 주문자명과 같아야 확인할 수 있습니다. 정확한 금액을 입금해 주세요. 운영자가 실제 은행 내역의 입금자명과 금액을 대조한 뒤 문자와 이메일로 주문 확정 안내를 보내드립니다.':'The depositor name must match the buyer name. Transfer the exact amount shown above. After matching the name and amount against the actual bank transaction, we will send your order confirmation by text message and email.'}</p></div>`:''}<p>${ko?'전 제품 무료배송입니다. 입금 확인 후 영업일 기준 다음날부터 각 브랜드가 직접 출고를 시작합니다. 브랜드별로 나눠 배송될 수 있으며 배송·제품 CS는 해당 브랜드가 담당합니다.':'All products ship free. Each brand starts dispatching from the next business day after payment verification. Items may arrive in separate packages; the brands handle delivery and product support.'}</p><p>${ko?'주문·입금 문의':'Order and payment support'}: <a href="mailto:hosannagod@gmail.com">hosannagod@gmail.com</a></p><a href="${preview?'/live/store':'/s/'+esc(order.short_code)}">${ko?'제품 더 둘러보기 →':'Continue shopping →'}</a></section>${footer}`;
      document.getElementById('receipt-language').onchange=event=>{language=event.target.value;sessionStorage.setItem('seoul-live-language',language);renderReceipt(receiptData,preview);};
    };
    if(tab==='receipt-preview'){
      receiptData={order:{order_code:'PREVIEW-ONLY',items:[{product_name:'예시 상품',name_en:'Sample product',quantity:1,unit_price:16900}],shipping_fee:0,total_amount:16900,depositor_name:'Example Buyer',payment_status:'pending',host_name:'SEOUL SCENT'},bank:{account:'1005-***-******'}};renderReceipt(receiptData,true);
    }else api(`/api/live/orders/${document.body.dataset.order}`).then(value=>{receiptData=value;renderReceipt(value);}).catch(()=>{root.innerHTML='<p>Order not found / 주문을 찾을 수 없습니다.</p>';});
    return;
  }
  const kst = (value) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  const elapsed = (start, end) => { const minutes = Math.max(0, Math.floor(((end ?? Date.now()) - start) / 60000)); return `${Math.floor(minutes / 60)}h ${minutes % 60}m`; };
  if (tab === "host") {
    const token = document.body.dataset.token;
    const refresh = async () => {
      const data = await api(`/api/live/host/${token}`);
      const href = `${location.origin}/s/${data.host.short_code}`;
      const active = data.sessions.find((session) => session.ended_at === null);
      root.innerHTML = `<header class="commerce-public-header"><a href="/">SEOUL SCENT<small>HOST DESK</small></a></header><section class="commerce-hero"><p>PRIVATE HOST DASHBOARD</p><h1>${esc(data.host.name)}</h1><span>${labels.en.private}</span></section><div class="commerce-host-panel"><div class="commerce-host-stats"><div><small>${labels.en.orders}</small><strong>${Number(data.stats.paid_orders)}</strong></div><div><small>${labels.en.sales}</small><strong>${money(data.stats.sales)}</strong></div><div><small>${labels.en.commission} · ${data.host.commission_rate}%</small><strong>${money(data.stats.commission)}</strong></div></div><section class="commerce-host-photo"><span class="commerce-host-photo-avatar">${data.host.has_avatar ? `<img src="/api/live/avatar/${esc(data.host.ref_code)}" alt="">` : esc(data.host.name.slice(0, 1).toUpperCase())}</span><div><strong>Your shop photo</strong><p>Upload a clear portrait to appear on your public host card.</p><label class="commerce-photo-consent"><input type="checkbox" id="commerce-photo-consent"> I own this photo and agree to display it on my public Seoul Scent shop.</label><label class="commerce-avatar-upload">Choose photo<input type="file" id="commerce-host-avatar" accept="image/jpeg,image/png,image/webp"></label></div></section><section class="commerce-broadcast"><div><h2>Broadcast check-in <small>· KST</small></h2><p>Tap when your stream begins and ends. This is your activity record; it does not verify the stream on TikTok or Instagram.</p></div><div class="commerce-broadcast-state">${active ? `<span class="commerce-live-pill">● LIVE · since ${esc(kst(active.started_at))}</span><button id="commerce-stop" class="commerce-stop">End broadcast</button>` : `<span>Currently offline</span><button id="commerce-start" ${data.host.status === "paused" ? "disabled" : ""}>Start broadcast</button>`}</div><p id="commerce-message" role="status"></p><h3>Recent broadcasts</h3>${data.sessions.length ? `<div class="commerce-session-list">${data.sessions.map((session) => `<div><strong>${esc(kst(session.started_at))} KST</strong><small>${session.ended_at ? `${esc(kst(session.ended_at))} KST · ${elapsed(session.started_at, session.ended_at)}` : "In progress"} · ${esc(session.platform || "Live")}</small></div>`).join("")}</div>` : `<p>No broadcast records yet.</p>`}</section><h2>${labels.en.link}</h2><div class="commerce-share"><a href="${esc(href)}">${esc(href)}</a><button id="commerce-copy">Copy link</button></div><p>${labels.en.note}</p><p>${labels.en.private}</p></div>${footer}`;
      document.getElementById("commerce-copy").onclick = () => navigator.clipboard.writeText(href).then(() => { document.getElementById("commerce-copy").textContent = "Copied"; });
    };
    root.addEventListener("change", async (event) => {
      if (event.target.id !== "commerce-host-avatar") return;
      const file = event.target.files?.[0]; if (!file) return;
      if (!document.getElementById("commerce-photo-consent").checked) return note("Please confirm permission to display your photo.", true);
      try { await api(`/api/live/host/${token}/avatar`, "POST", { data_url: await photoDataUrl(file), consent: true }); await refresh(); note("Your shop photo was updated."); }
      catch (error) { note(error.message, true); }
    });
    root.addEventListener("click", async (event) => {
      const action = event.target.id === "commerce-start" ? "start" : event.target.id === "commerce-stop" ? "stop" : "";
      if (!action) return;
      event.target.disabled = true;
      try { await api(`/api/live/host/${token}/sessions/${action}`, "POST", {}); await refresh(); }
      catch (error) { note(error.message, true); event.target.disabled = false; }
    });
    refresh().catch(() => { root.innerHTML = `<p class="commerce-empty">This private link has expired or is invalid.</p>`; });
    return;
  }
  if (tab === "sessions") {
    let data, query = "";
    const render = () => {
      const rows = data.sessions.filter((row) => !query || `${row.host_name} ${row.host_email} ${row.platform}`.toLowerCase().includes(query.toLowerCase()));
      const active = data.active_count.count;
      root.innerHTML = `<div class="catalog-summary"><div><span>진행 중 방송</span><strong>${active}</strong></div><div><span>방송 기록</span><strong>${data.sessions.length}</strong></div><div><span>종료된 방송 시간</span><strong>${elapsed(0, rows.reduce((sum, row) => sum + (row.ended_at ? row.ended_at - row.started_at : 0), 0))}</strong></div></div><section class="catalog-panel"><div class="catalog-panel-head"><div><h2>호스트 방송 기록</h2><p class="commerce-hint">호스트가 전용 화면에서 누른 시작·종료 버튼을 서버 시간으로 기록합니다. 실제 플랫폼 방송 여부는 별도로 확인해야 합니다.</p></div><a class="catalog-primary" href="/api/work/admin/live/sessions.xlsx">전체 기록 엑셀</a></div><div class="catalog-filters"><input id="commerce-session-search" placeholder="호스트·이메일·플랫폼 검색" value="${esc(query)}"></div><div class="catalog-table-wrap"><table class="catalog-table"><thead><tr><th>호스트</th><th>플랫폼</th><th>시작 · KST</th><th>종료 · KST</th><th>진행 시간</th><th>상태</th></tr></thead><tbody>${rows.length ? rows.map((row) => `<tr><td><strong>${esc(row.host_name)}</strong><small>${esc(row.host_email)}</small></td><td>${esc(row.platform || "—")}</td><td>${esc(kst(row.started_at))}</td><td>${row.ended_at ? esc(kst(row.ended_at)) : "—"}</td><td>${elapsed(row.started_at, row.ended_at)}</td><td>${row.ended_at ? (row.ended_source === "admin" ? "관리자 종료" : "종료") : `<span class="commerce-live-pill">● 방송 중</span><button class="commerce-admin-stop" data-stop-session="${row.id}">종료 처리</button>`}</td></tr>`).join("") : `<tr><td colspan="6" class="catalog-empty">아직 방송 기록이 없습니다.</td></tr>`}</tbody></table></div></section>`;
      document.getElementById("commerce-session-search").oninput = (event) => { query = event.target.value; render(); document.getElementById("commerce-session-search").focus(); };
    };
    root.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-stop-session]");
      if (!button || !confirm("호스트가 종료 버튼을 누르지 않은 방송 기록을 지금 종료 처리할까요?")) return;
      button.disabled = true;
      try {
        await api(`/api/work/admin/live/sessions/${button.dataset.stopSession}/stop`, "POST", {});
        data = await api("/api/work/admin/live/sessions"); render(); note("방송 기록을 관리자 종료로 처리했습니다.");
      } catch (error) { note(error.message, true); button.disabled = false; }
    });
    api("/api/work/admin/live/sessions").then((value) => { data = value; render(); }).catch((error) => note(error.message, true));
    return;
  }
  if (tab === "storefronts") {
    let data, selectedId = 0, selectedProducts = new Set(), selectedPreview = new Set(), search = "", generated = [];
    const refresh = async () => { data = await api("/api/work/admin/live/storefronts"); selectedPreview = new Set(data.preview_selection.map((row) => row.product_id)); render(); };
    const render = () => {
      const current = data.storefronts.find((row) => row.id === selectedId);
      const ready = data.products.filter((p) => p.live_price > 0 && (p.stock_qty > 0 || p.brand_direct) && p.shipping_fee !== null && p.supplier_id);
      root.innerHTML = `<div class="catalog-summary"><div><span>정보 입력 완료 호스트</span><strong>${data.hosts.length}</strong></div><div><span>발급된 판매 채널</span><strong>${data.storefronts.length}</strong></div><div><span>판매가 확정 제품</span><strong>${ready.length}</strong></div><div><span>결제 방식</span><strong>수동 계좌이체</strong></div></div><section class="catalog-panel"><div class="catalog-panel-head"><div><h2>호스트별 판매 링크</h2><p class="commerce-hint">공유용 판매 링크와 비공개 호스트 화면 링크를 각각 발급합니다. 공급사·판매가·재고를 확인한 제품을 배정하고 채널을 운영으로 바꾸면 계좌이체 주문을 받습니다.</p></div><button class="catalog-primary" id="commerce-setup" ${data.hosts.every((host) => data.storefronts.some((store) => store.applicant_id === host.id)) ? "disabled" : ""}>정보 입력 완료 호스트 링크 발급</button></div><div class="commerce-host-list">${data.storefronts.length ? data.storefronts.map((row) => { const href = `${location.origin}/s/${row.short_code}`; const demoHref = `${location.origin}/d/${row.short_code}`; return `<article class="commerce-host-row ${row.id === selectedId ? "selected" : ""}"><span class="commerce-host-list-avatar">${row.has_avatar ? `<img src="/api/live/avatar/${esc(row.ref_code)}" alt="">` : esc(row.host_name.slice(0, 1).toUpperCase())}</span><div><strong>${esc(row.host_name)}</strong><small>${esc(row.platform)} · ${esc(row.host_email)}</small><a href="${esc(href)}" target="_blank" rel="noopener">${esc(href)}</a><small>상품 ${row.product_count}개 · 결제 완료 ${row.paid_orders}건 · 매출 ${money(row.paid_sales)}</small></div><div class="commerce-host-actions"><label class="commerce-avatar-upload">프로필 사진 등록<input type="file" accept="image/jpeg,image/png,image/webp" data-avatar-file="${row.id}"></label>${row.has_avatar ? `<button data-delete-avatar="${row.id}">사진 삭제</button>` : ""}<a href="${esc(demoHref)}" target="_blank" rel="noopener">구매 체험 ↗</a><button data-copy="${esc(href)}">판매 링크 복사</button><button data-rotate-short="${row.id}">고객 링크 재발급</button><button data-rotate="${row.id}">호스트 전용 링크 재발급</button><button data-select="${row.id}">상품·수익쉐어 관리</button></div></article>`; }).join("") : `<p class="commerce-empty">아직 발급된 링크가 없습니다.</p>`}</div></section>${current ? `<section class="catalog-panel commerce-editor"><div class="catalog-panel-head"><h2>${esc(current.host_name)} · 판매 설정</h2></div><div class="commerce-editor-fields"><label>수익 쉐어 (%)<input id="commerce-rate" type="number" min="15" max="30" step="1" value="${current.commission_bps / 100}"></label><label>상태<select id="commerce-status"><option value="draft" ${current.status === "draft" ? "selected" : ""}>초안</option><option value="paused" ${current.status === "paused" ? "selected" : ""}>중지</option><option value="active" ${current.status === "active" ? "selected" : ""}>운영 · 계좌이체 주문 가능</option></select></label><button id="commerce-save-settings" class="catalog-primary">설정 저장</button></div><div class="catalog-filters"><input id="commerce-search" placeholder="브랜드·상품 검색" value="${esc(search)}"></div><div class="commerce-product-list">${data.products.filter((p) => `${p.brand} ${p.name} ${p.name_en}`.toLowerCase().includes(search.toLowerCase())).map((p) => `<label class="commerce-product-row"><input type="checkbox" data-product="${p.id}" ${selectedProducts.has(p.id) ? "checked" : ""} ${!(p.live_price > 0 && (p.stock_qty > 0 || p.brand_direct) && p.shipping_fee !== null && p.supplier_id) ? "disabled" : ""}><span><strong>${esc(p.name_en || p.name)}</strong><small>${esc(p.brand)} · ${p.live_price > 0 ? money(p.live_price) : "판매가 미입력"} ${p.supplier_id ? "" : "· 공급사 미지정"} ${p.brand_direct ? "· 브랜드 직배송" : p.stock_qty > 0 ? "" : "· 재고 미확인"} ${p.shipping_fee !== null ? "" : "· 배송비 미입력"}</small></span></label>`).join("")}</div><div class="commerce-editor-foot"><span>선택 ${selectedProducts.size}개 · 초기 권장 20개</span><button id="commerce-save-products" class="catalog-primary">판매 상품 저장</button></div></section>` : ""}${generated.length ? `<section class="catalog-panel commerce-generated"><div class="catalog-panel-head"><h2>새로 발급한 호스트 비공개 링크</h2></div><p>이 화면을 떠나면 비공개 링크를 다시 볼 수 없습니다. 분실 시 호스트별로 재발급하세요.</p>${generated.map((row) => `<div><strong>${esc(row.host_name)}</strong><code>${esc(row.host_url)}</code><button data-copy="${esc(row.host_url)}">복사</button></div>`).join("")}</section>` : ""}`;
      root.insertAdjacentHTML("beforeend", `<section class="catalog-panel commerce-editor"><div class="catalog-panel-head"><div><h2>공통 예시 상품 카탈로그 · ${selectedPreview.size}개</h2><p class="commerce-hint">호스트별 실제 배정·판매가와 무관한 목업입니다. 결제는 불가능합니다.</p></div><button id="commerce-save-preview" class="catalog-primary">예시 상품 저장</button></div><div class="commerce-product-list">${data.preview_candidates.map((p) => `<label class="commerce-product-row"><input type="checkbox" data-preview-product="${p.id}" ${selectedPreview.has(p.id) ? "checked" : ""}><span><strong>${esc(p.name)}</strong><small>${esc(p.brand)} · ${esc(p.status)}</small></span></label>`).join("")}</div></section>`);
      root.insertAdjacentHTML("beforeend", `<section class="catalog-panel commerce-settings"><div><h2>호스트·제품 추가</h2><p><a href="/admin/live">호스트 추가·관리 →</a> · <a href="/admin/live/products">제품 추가·가격·공급사 관리 →</a></p><p>정보 입력을 완료한 새 호스트는 위 링크 발급 버튼으로 추가할 수 있습니다.</p></div></section>`);
      if(current) root.insertAdjacentHTML("beforeend", `<section class="catalog-panel commerce-settings"><h2>선택 상품 상세·대표사진</h2>${data.products.filter(p=>selectedProducts.has(p.id)).map(p=>`<details class="commerce-sale-editor" data-sale-product="${p.id}"><summary>${esc(p.brand)} · ${esc(p.name)}</summary><label>한국어 상세<textarea data-sale-description>${esc(p.description_ko)}</textarea></label><label>대표사진<input type="file" data-sale-photo accept="image/jpeg,image/png,image/webp"></label><label><input type="checkbox" data-sale-direct ${p.brand_direct?'checked':''}> 브랜드 직배송 주문 접수 (확정 재고 미입력 시에도 주문 가능)</label><label>수량별 단가 JSON<textarea data-sale-tiers>${esc(p.quantity_tiers_json || '[]')}</textarea></label><small>예: [{"min_qty":1,"unit_price":28050},{"min_qty":3,"unit_price":26400}]</small><button data-save-sale="${p.id}">상세·사진 저장</button></details>`).join('')}</section>`);
      const settings = data.checkout_settings;
      root.insertAdjacentHTML("beforeend", `<section class="catalog-panel commerce-editor"><div class="catalog-panel-head"><div><h2>계좌이체 판매 전 필수 안내</h2><p class="commerce-hint">실제 배송·반품 조건을 확인한 후 입력하세요. 문의는 hosannagod@gmail.com으로 접수합니다. 모두 등록해야 판매 채널을 운영으로 바꿀 수 있습니다.</p></div></div><div class="commerce-settings"><p>문의 이메일: <a href="mailto:hosannagod@gmail.com">hosannagod@gmail.com</a></p>${[["shipping_ko","배송 조건 · 한국어"],["shipping_en","Shipping · English"],["shipping_zh","配送条件 · 中文"],["returns_ko","교환·반품 조건 · 한국어"],["returns_en","Returns · English"],["returns_zh","退换货 · 中文"]].map(([key,label]) => `<label>${label}<textarea data-checkout-setting="${key}" maxlength="2000">${esc(settings[key])}</textarea></label>`).join("")}<button id="commerce-save-checkout-settings" class="catalog-primary">판매 안내 저장</button></div></section>`);
      document.getElementById("commerce-search")?.addEventListener("input", (event) => { search = event.target.value; render(); document.getElementById("commerce-search").focus(); });
    };
    root.addEventListener("change", async (event) => {
      if (event.target.dataset.product) { const productId = Number(event.target.dataset.product); event.target.checked ? selectedProducts.add(productId) : selectedProducts.delete(productId); }
      if (event.target.dataset.previewProduct) { const productId = Number(event.target.dataset.previewProduct); event.target.checked ? selectedPreview.add(productId) : selectedPreview.delete(productId); }
      if (event.target.dataset.avatarFile) {
        const file = event.target.files?.[0]; if (!file) return;
        try {
          await api(`/api/work/admin/live/storefronts/${event.target.dataset.avatarFile}/avatar`, "POST", { data_url: await photoDataUrl(file) });
          await refresh(); note("호스트 사진을 등록했습니다.");
        } catch (error) { note(error.message, true); }
      }
    });
    root.addEventListener("click", async (event) => {
      const button = event.target.closest("button"); if (!button) return;
      try {
        if(button.dataset.saveSale){const panel=button.closest('[data-sale-product]'),file=panel.querySelector('[data-sale-photo]').files?.[0];await api(`/api/work/admin/live/products/${button.dataset.saveSale}/sale-details`,'PATCH',{description_ko:panel.querySelector('[data-sale-description]').value,quantity_tiers:JSON.parse(panel.querySelector('[data-sale-tiers]').value),brand_direct:panel.querySelector('[data-sale-direct]').checked,bundle_components:JSON.parse(data.products.find(p=>p.id===Number(button.dataset.saveSale)).bundle_components_json||'[]'),...(file?{image_data_url:await productPhotoData(file)}:{})});await refresh();return note('상품 상세를 저장했습니다.');}
        if (button.dataset.copy) return await copy(button.dataset.copy);
        if (button.dataset.deleteAvatar) { await api(`/api/work/admin/live/storefronts/${button.dataset.deleteAvatar}/avatar`, "DELETE", {}); await refresh(); return note("호스트 사진을 삭제했습니다."); }
        if (button.dataset.select) { selectedId = Number(button.dataset.select); selectedProducts = new Set(data.assignments.filter((row) => row.storefront_id === selectedId).map((row) => row.product_id)); return render(); }
        if (button.id === "commerce-setup") { const result = await api("/api/work/admin/live/storefronts/setup", "POST", {}); generated = result.created.map((row) => ({ ...row, host_url: location.origin + row.host_url })); await refresh(); return note(`${result.count}명에게 판매·호스트 링크를 발급했습니다.`); }
        if (button.dataset.rotateShort) { if (!confirm("기존 고객 링크가 즉시 무효가 됩니다. 재발급할까요?")) return; await api(`/api/work/admin/live/storefronts/${button.dataset.rotateShort}/rotate-short-link`, "POST", {}); await refresh(); return note("고객용 짧은 링크를 재발급했습니다."); }
        if (button.dataset.rotate) { if (!confirm("기존 호스트 비공개 링크가 즉시 무효가 됩니다. 재발급할까요?")) return; const result = await api(`/api/work/admin/live/storefronts/${button.dataset.rotate}/rotate-host-link`, "POST", {}); generated = [{ host_name: data.storefronts.find((row) => row.id === Number(button.dataset.rotate)).host_name, host_url: location.origin + result.host_url }]; render(); return note("비공개 링크를 재발급했습니다."); }
        if (button.id === "commerce-save-preview") { await api("/api/work/admin/live/preview-products", "POST", { product_ids: [...selectedPreview] }); await refresh(); return note("목업 상품을 저장했습니다."); }
        if (button.id === "commerce-save-checkout-settings") { const values = Object.fromEntries([...root.querySelectorAll("[data-checkout-setting]")].map((field) => [field.dataset.checkoutSetting, field.value])); await api("/api/work/admin/live/checkout-settings", "PUT", values); await refresh(); return note("계좌이체 판매 안내를 저장했습니다."); }
        if (button.id === "commerce-save-settings") { await api(`/api/work/admin/live/storefronts/${selectedId}`, "PATCH", { commission_rate: Number(document.getElementById("commerce-rate").value), status: document.getElementById("commerce-status").value }); await refresh(); return note("설정을 저장했습니다."); }
        if (button.id === "commerce-save-products") { await api(`/api/work/admin/live/storefronts/${selectedId}/products`, "PUT", { product_ids: [...selectedProducts] }); await refresh(); return note("판매 상품을 저장했습니다."); }
      } catch (error) { note(error.message, true); }
    });
    refresh().catch((error) => note(error.message, true));
    return;
  }
  if (tab === "orders") {
    let data, demoData = { orders: [] }, query = "", status = "", brandPreview = { id:0, loading:false, data:null, error:"" };
    const render = () => {
      const rows = data.orders.filter((row) => (!status || row.payment_status === status) && (!query || `${row.order_code} ${row.host_name} ${row.product_name} ${row.recipient_name}`.toLowerCase().includes(query.toLowerCase())));
      root.innerHTML = `<div class="catalog-summary"><div><span>전체 주문</span><strong>${data.summary.orders}</strong></div><div><span>결제 완료 매출</span><strong>${money(data.summary.sales)}</strong></div><div><span>미정산 수익 쉐어</span><strong>${money(data.summary.unsettled_commission)}</strong></div><div><span>주문 원본</span><strong>통합</strong></div></div><section class="catalog-panel"><div class="catalog-panel-head"><div><h2>전체 주문·발주</h2><p class="commerce-hint">주문에는 호스트 코드와 공급사가 함께 기록됩니다. 결제 완료 후 출고·정산을 관리할 수 있습니다.</p></div><div class="commerce-order-downloads"><a class="catalog-primary" href="/api/work/admin/live/orders.xlsx">전체 주문 엑셀 다운로드</a><a class="catalog-primary" href="/api/work/admin/live/orders.xlsx?payment_status=paid">입금 완료 발주 명단</a></div></div><div class="catalog-filters"><input id="commerce-order-search" placeholder="주문번호·호스트·제품·수령인 검색" value="${esc(query)}"><select id="commerce-order-status"><option value="">전체 결제 상태</option>${["pending","virtual_account_waiting","paid","cancelled","refunded"].map((value) => `<option value="${value}" ${value === status ? "selected" : ""}>${value}</option>`).join("")}</select></div><div class="catalog-table-wrap"><table class="catalog-table"><thead><tr><th>주문번호</th><th>호스트·채널</th><th>공급사·제품</th><th>결제금액</th><th>결제·배송</th><th>수익 쉐어</th><th>출고·정산</th></tr></thead><tbody>${rows.length ? rows.map((row) => `<tr><td><strong>${esc(row.order_code)}</strong><small>${new Date(row.created_at).toLocaleString("ko-KR")}</small><small>주문자 ${esc(row.buyer_name || row.depositor_name)} · 수령인 ${esc(row.recipient_name)}</small><small>${esc(row.recipient_phone)} · ${esc(row.recipient_email)}</small><small>${esc(row.postal_code)} ${esc(row.address)} ${esc(row.address_detail)}</small></td><td>${esc(row.host_name)}<small>${esc(row.ref_code)}</small></td><td>${esc(row.supplier_name || "—")}<small>${JSON.parse(row.items_json || "[]").map((item) => `${esc(item.product_name)}${item.option_name ? ` (${esc(item.option_name)})` : ""} × ${item.quantity}`).join("<br>") || `${esc(row.product_name)} · ${row.quantity}개`}</small></td><td>${money(row.total_amount)}</td><td>${esc(row.payment_status)}<small>${esc(row.fulfillment_status)}</small>${row.bank_reference ? `<small>은행 참조: ${esc(row.bank_reference)}</small>` : ""}</td><td>${money((row.total_amount - row.shipping_fee) * row.commission_bps / 10000)}<small>${row.settled_at ? "정산 기록 완료" : "미정산"}</small></td><td>${row.payment_status === "paid" ? `<div class="commerce-confirmation-actions"><small>입금 확인 후 고객 안내 · 자동 발송 아님</small><a href="sms:${esc(row.recipient_phone.replace(/[^+0-9]/g, ''))}?body=${encodeURIComponent(`[SEOUL SCENT] 입금 확인 완료 / Payment confirmed. Order ${row.order_code} · ${money(row.total_amount)}. 입금 확인 후 영업일 기준 다음날부터 브랜드에서 출고합니다. Dispatch starts from the next business day. 문의 / Support: hosannagod@gmail.com`)}">확정 문자 작성 ↗</a>${row.recipient_email ? `<a href="mailto:${esc(row.recipient_email)}?subject=${encodeURIComponent(`[SEOUL SCENT] Payment confirmed · ${row.order_code}`)}&body=${encodeURIComponent(`Your bank transfer has been verified. / 입금이 확인되었습니다.\nOrder / 주문번호: ${row.order_code}\nTotal / 금액: ${money(row.total_amount)}\nEach brand starts dispatching from the next business day after payment verification. / 입금 확인 후 영업일 기준 다음날부터 각 브랜드가 직접 출고합니다.\nSupport / 문의: hosannagod@gmail.com`)}">확정 이메일 작성 ↗</a>` : ""}</div>` : ""}${row.payment_status === "pending" ? `<details class="commerce-order-action" data-order="${row.id}"><summary>입금 확인</summary><small>고객 기재 입금자: ${esc(row.depositor_name)} · 확인 금액 ${money(row.total_amount)}</small><input class="bank-depositor" placeholder="은행 내역 입금자명" autocomplete="off"><input class="bank-amount" type="number" min="1" placeholder="실제 입금액" autocomplete="off"><input class="bank-reference" placeholder="은행 거래 참조번호" autocomplete="off"><button data-confirm="${row.id}">은행 입금 확인 완료</button><button data-cancel="${row.id}">입금 대기 주문 취소</button></details>` : row.payment_status === "paid" ? `<details class="commerce-order-action" data-order="${row.id}"><summary>관리</summary>${JSON.parse(row.items_json || "[]").map(item=>`<div class="commerce-item-shipping" data-shipping-item="${item.id}" data-order-id="${row.id}"><small>${esc(item.supplier_name)} · ${esc(item.product_name)}</small><select class="item-ship-status">${["new","preparing","shipped","delivered"].map(value=>`<option value="${value}" ${item.fulfillment_status===value?"selected":""}>${value}</option>`).join("")}</select><input class="item-carrier" placeholder="택배사" value="${esc(item.carrier)}"><input class="item-tracking" placeholder="송장번호" value="${esc(item.tracking_number)}"><button data-save-item-shipping="${item.id}">이 상품 배송 저장</button></div>`).join("")}<small>전체 주문 배송 상태</small><select class="ship-status">${["new","preparing","shipped","delivered"].map((value) => `<option value="${value}" ${row.fulfillment_status === value ? "selected" : ""}>${value}</option>`).join("")}</select><input class="ship-carrier" placeholder="택배사" value="${esc(row.carrier)}"><input class="ship-tracking" placeholder="송장번호" value="${esc(row.tracking_number)}"><button data-ship="${row.id}">배송 저장</button>${!row.settled_at && ["shipped","delivered"].includes(row.fulfillment_status) ? `<button data-settle="${row.id}">정산 기록</button>` : ""}</details>` : "—"}</td></tr>`).join("") : `<tr><td colspan="7" class="catalog-empty">현재 주문이 없습니다. 호스트별 계좌이체 주문이 이곳에 모입니다.</td></tr>`}</tbody></table></div></section>`;
      root.insertAdjacentHTML('beforeend',`<section class="catalog-panel commerce-brand-exports"><div class="catalog-panel-head"><div><h2>브랜드별 입금 완료 배송 명단</h2><p class="commerce-hint">브랜드를 선택하면 입금 완료 배송 명단을 먼저 확인한 뒤 엑셀로 내려받을 수 있습니다.</p></div></div><div class="commerce-brand-export-grid">${(data.suppliers||[]).map(supplier=>`<button type="button" class="catalog-primary" data-brand-preview="${supplier.id}" aria-expanded="${brandPreview.id===supplier.id}" aria-controls="commerce-brand-shipping-preview"><span>${esc(supplier.name)}</span><span class="commerce-export-label">명단 확인 →</span></button>`).join('') || '<p class="commerce-empty">등록된 브랜드가 없습니다.</p>'}</div></section>`);
      if(brandPreview.id){
        const supplier=data.suppliers.find(row=>row.id===brandPreview.id),list=brandPreview.data;
        const shippingStatus={new:"출고 대기",preparing:"배송 준비",shipped:"배송 중",delivered:"배송 완료",cancelled:"취소"};
        root.querySelector('.commerce-brand-exports').insertAdjacentHTML('beforeend',`<section id="commerce-brand-shipping-preview" class="commerce-brand-shipping-preview" aria-live="polite"><div class="catalog-panel-head"><div><h3>${esc(supplier?.name)} · 입금 완료 배송 명단</h3>${list?`<p class="commerce-hint">주문 ${list.summary.orders}건 · 상품 ${list.summary.items}건 · 총 ${list.summary.quantity}개</p>`:''}</div><div class="commerce-order-downloads">${list?`<a class="catalog-primary" href="/api/work/admin/live/orders.xlsx?payment_status=paid&supplier_id=${brandPreview.id}">이 명단 엑셀 다운로드 ↓</a>`:''}<button type="button" class="catalog-secondary" data-brand-preview-close>닫기</button></div></div>${brandPreview.loading?'<p class="commerce-preview-status">배송 명단을 불러오는 중입니다.</p>':brandPreview.error?`<p class="commerce-preview-status" role="alert">${esc(brandPreview.error)}</p>`:list?.rows.length?`<div class="catalog-table-wrap" tabindex="0" aria-label="브랜드별 배송 명단"><table class="catalog-table commerce-shipping-table"><thead><tr><th>주문번호·호스트</th><th>상품·옵션</th><th>수량·금액</th><th>수령인·연락처</th><th>배송지</th><th>배송상태·송장</th></tr></thead><tbody>${list.rows.map(row=>`<tr><td><strong>${esc(row.order_code)}</strong><small>${new Date(row.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} (한국시간)</small><small>${esc(row.host_name)}</small></td><td><strong>${esc(row.product_name)}</strong>${row.option_name?`<small>${esc(row.option_name)}</small>`:''}</td><td>${row.quantity}개<small>${money(row.item_amount)}</small></td><td>${esc(row.recipient_name)}<small>${esc(row.recipient_phone)}</small></td><td>${esc(row.postal_code)}<small>${esc(row.address)} ${esc(row.address_detail)}</small></td><td>${esc(shippingStatus[row.fulfillment_status]||row.fulfillment_status)}<small>${esc(row.carrier)} ${esc(row.tracking_number)}</small></td></tr>`).join('')}</tbody></table></div>`:'<p class="commerce-preview-status">이 브랜드의 입금 완료 주문이 아직 없습니다.</p>'}</section>`);
      }
      root.insertAdjacentHTML("beforeend", `<section class="catalog-panel commerce-editor"><div class="catalog-panel-head"><div><h2>구매 체험 기록 · ${demoData.orders.length}건</h2><p class="commerce-hint">모의 주문과 결제입니다. 실제 매출·발주·정산에 포함되지 않습니다.</p></div></div><div class="catalog-table-wrap"><table class="catalog-table"><thead><tr><th>체험 주문</th><th>호스트</th><th>상품</th><th>체험 금액</th><th>상태</th></tr></thead><tbody>${demoData.orders.length ? demoData.orders.map((row) => { const items = JSON.parse(row.items_json); return `<tr><td>${esc(row.order_code)}</td><td>${esc(row.host_name)}</td><td>${items.map((item) => `${esc(item.name)} × ${item.quantity}`).join("<br>")}</td><td>${money(row.total_amount)}</td><td>${row.status === "paid" ? "모의 결제 완료" : "체험 주문 접수"}</td></tr>`; }).join("") : `<tr><td colspan="5" class="catalog-empty">아직 구매 체험 기록이 없습니다.</td></tr>`}</tbody></table></div></section>`);
      document.getElementById("commerce-order-search").oninput = (event) => { query = event.target.value; render(); document.getElementById("commerce-order-search").focus(); };
      document.getElementById("commerce-order-status").onchange = (event) => { status = event.target.value; render(); };
    };
    root.addEventListener('click',async event=>{
      const button=event.target.closest('[data-brand-preview],[data-brand-preview-close]');if(!button)return;
      if(button.hasAttribute('data-brand-preview-close')){brandPreview={id:0,loading:false,data:null,error:""};render();return;}
      const supplierId=Number(button.dataset.brandPreview);
      brandPreview={id:supplierId,loading:true,data:null,error:""};render();
      document.getElementById('commerce-brand-shipping-preview')?.scrollIntoView({behavior:'smooth',block:'nearest'});
      try{const list=await api('/api/work/admin/live/shipping-list?supplier_id='+supplierId);if(brandPreview.id!==supplierId)return;brandPreview={id:supplierId,loading:false,data:list,error:""};}
      catch(error){if(brandPreview.id!==supplierId)return;brandPreview={id:supplierId,loading:false,data:null,error:error.message};}
      render();
    });
    root.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-ship],button[data-settle],button[data-confirm],button[data-cancel],button[data-save-item-shipping]");
      if (!button) return;
      try {
        if(button.dataset.saveItemShipping){const panel=button.closest('[data-shipping-item]');await api(`/api/work/admin/live/orders/${panel.dataset.orderId}/items/${button.dataset.saveItemShipping}/shipping`,'PATCH',{status:panel.querySelector('.item-ship-status').value,carrier:panel.querySelector('.item-carrier').value,tracking_number:panel.querySelector('.item-tracking').value});data=await api('/api/work/admin/live/orders');render();return note('상품별 배송을 저장했습니다.');}
        if (button.dataset.cancel) {
          const reason = prompt("취소 사유를 입력해 주세요.");
          if (!reason) return;
          await api(`/api/work/admin/live/orders/${button.dataset.cancel}/cancel`, "POST", { reason });
          note("입금 대기 주문을 취소했습니다.");
        } else if (button.dataset.confirm) {
          const panel = button.closest("[data-order]");
          if (!confirm("실제 우리은행 거래 내역에서 입금액과 입금자명을 확인했습니까?")) return;
          await api(`/api/work/admin/live/orders/${button.dataset.confirm}/confirm-payment`, "POST", { confirmed_amount: Number(panel.querySelector(".bank-amount").value), depositor_name: panel.querySelector(".bank-depositor").value, bank_reference: panel.querySelector(".bank-reference").value });
          note("은행 거래 내역 대조 후 결제 완료로 처리했습니다.");
        } else if (button.dataset.ship) {
          const panel = button.closest("[data-order]");
          await api(`/api/work/admin/live/orders/${button.dataset.ship}/shipping`, "PATCH", { status: panel.querySelector(".ship-status").value, carrier: panel.querySelector(".ship-carrier").value, tracking_number: panel.querySelector(".ship-tracking").value });
          note("배송 정보를 저장했습니다.");
        } else {
          const reference = prompt("실제 수익 쉐어 이체 내역의 참조번호를 입력해 주세요.");
          if (!reference) return;
          await api(`/api/work/admin/live/orders/${button.dataset.settle}/settle`, "POST", { reference });
          note("정산 이력을 기록했습니다.");
        }
        data = await api("/api/work/admin/live/orders"); render();
      } catch (error) { note(error.message, true); }
    });
    Promise.all([api("/api/work/admin/live/orders"), api("/api/work/admin/live/demo-orders")]).then(([orders, demos]) => { data = orders; demoData = demos; render(); }).catch((error) => note(error.message, true));
  }
})();
