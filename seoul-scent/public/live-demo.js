(() => {
  const root = document.getElementById("demo-root");
  if (!root) return;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const money = (value) => `₩${Number(value || 0).toLocaleString("ko-KR")}`;
  const api = async (path, method = "GET", body) => {
    const response = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Unable to load demo.");
    return data;
  };
  const words = {
    en: { shop: "Live Shop Demo", banner: "TEST ONLY · No real order, delivery or payment. Do not transfer money.", products: "Products", detail: "Product details", detailNote: "This preview uses catalog data. Ingredients, claims, images and the final selling price must be confirmed before real sales.", demoPrice: "Demo price", volume: "Size / option", cart: "Cart", add: "Add to cart", viewCart: "View cart", empty: "Your cart is empty.", remove: "Remove", checkout: "Continue to checkout", continueShopping: "Continue shopping", buyer: "Buyer details", name: "Name", phone: "Phone", postal: "Postal code", address: "Address", agree: "I understand this is a demo order. No money will be transferred or goods shipped.", place: "Place demo order", total: "Demo total", back: "Back to products", pay: "Simulate bank transfer confirmation", pending: "Demo order placed", paid: "Demo payment confirmed", noBank: "No bank account is shown in this demo. Press the button to simulate a transfer confirmation.", receipt: "Demo order receipt", saved: "Buyer details are used only on this screen and are not sent to the server.", host: "Hosted by", list: "Products in this order" },
    ko: { shop: "라이브 스토어 체험", banner: "체험 전용 · 실제 주문·배송·입금이 아닙니다. 돈을 송금하지 마세요.", products: "상품", detail: "상품 상세", detailNote: "실제 카탈로그의 브랜드·제품명·용량을 사용한 화면입니다. 성분·효능·이미지·판매가는 실제 판매 전 확인해야 합니다.", demoPrice: "체험 가격", volume: "용량·옵션", cart: "장바구니", add: "장바구니 담기", viewCart: "장바구니 보기", empty: "장바구니가 비었습니다.", remove: "삭제", checkout: "결제하러 가기", continueShopping: "제품 더 둘러보기", buyer: "구매자 정보", name: "이름", phone: "연락처", postal: "우편번호", address: "주소", agree: "실제 결제나 배송이 없는 체험 주문임을 확인했습니다.", place: "체험 주문 접수", total: "체험 합계", back: "상품으로 돌아가기", pay: "계좌이체 확인 체험", pending: "체험 주문 접수", paid: "모의 결제 완료", noBank: "체험 화면에는 실제 계좌번호가 표시되지 않습니다. 버튼을 눌러 입금 확인을 체험하세요.", receipt: "체험 주문 확인", saved: "구매자 정보는 이 화면에서만 사용되며 서버에 전송되지 않습니다.", host: "호스트", list: "주문 상품" },
    zh: { shop: "直播商店体验", banner: "仅供测试 · 不会产生真实订单、配送或付款。请勿汇款。", products: "商品", detail: "商品详情", detailNote: "此页面使用商品目录中的品牌、名称与规格。成分、功效、图片和最终售价须在正式销售前确认。", demoPrice: "演示价格", volume: "规格", cart: "购物车", add: "加入购物车", viewCart: "查看购物车", empty: "购物车为空。", remove: "移除", checkout: "去结算", continueShopping: "继续选购", buyer: "收件信息", name: "姓名", phone: "电话", postal: "邮编", address: "地址", agree: "我明白这是没有真实付款或配送的演示订单。", place: "提交演示订单", total: "演示合计", back: "返回商品", pay: "模拟银行转账确认", pending: "演示订单已提交", paid: "模拟付款完成", noBank: "演示页面不显示真实银行账号。点击按钮即可模拟确认。", receipt: "演示订单确认", saved: "收件信息仅在当前页面使用，不会发送到服务器。", host: "主播", list: "订单商品" },
  };
  let language = "en", data, detailId = 0, view = "products", receipt;
  const cart = new Map();
  const short = document.body.dataset.short;
  const isReceipt = location.pathname.startsWith("/d/order/");
  const cartKey = `seoul-live-demo-cart:${short}`;
  const saveCart = () => { try { sessionStorage.setItem(cartKey, JSON.stringify([...cart])); } catch {} };
  const restoreCart = () => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(cartKey) || "[]");
      if (!Array.isArray(saved)) return;
      for (const [productId, quantity] of saved) {
        if (data.products.some((p) => p.id === productId) && Number.isInteger(quantity) && quantity >= 1 && quantity <= 10) cart.set(productId, quantity);
      }
    } catch {}
    saveCart();
  };
  const name = (p) => language === "zh" ? p.name_zh || p.name_en || p.name : language === "en" ? p.name_en || p.name : p.name;
  const header = (title) => `<header class="commerce-public-header"><a href="${isReceipt ? "#" : `/d/${esc(short)}`}">SEOUL SCENT<small>${esc(title)}</small></a><select id="demo-language" aria-label="Language"><option value="en" ${language === "en" ? "selected" : ""}>English</option><option value="ko" ${language === "ko" ? "selected" : ""}>한국어</option><option value="zh" ${language === "zh" ? "selected" : ""}>中文</option></select></header>`;
  const art = (brand) => `<div class="commerce-product-art"><span class="commerce-bottle"><i></i></span><b>${esc(brand || "SEOUL SCENT")}</b></div>`;
  const cartItems = () => [...cart].map(([productId, quantity]) => ({ product: data.products.find((p) => p.id === productId), quantity })).filter((item) => item.product);
  const total = () => cartItems().reduce((sum, { product, quantity }) => sum + product.demo_price * quantity, 0);
  const render = () => {
    const t = words[language];
    if (isReceipt) {
      if (!receipt) return;
      const o = receipt.order;
      root.innerHTML = `${header(t.shop)}<section class="commerce-hero"><p>SEOUL SCENT · DEMO</p><h1>${esc(o.status === "paid" ? t.paid : t.pending)}</h1><span>${esc(o.host_name)}</span></section><div class="demo-banner">${esc(t.banner)}</div><section class="demo-body"><h2>${esc(t.receipt)}</h2><p>${esc(o.order_code)}</p><h3>${esc(t.list)}</h3>${o.items.map((item) => `<div class="demo-line"><span>${esc(item.name)} × ${item.quantity}</span><strong>${money(item.demo_price * item.quantity)}</strong></div>`).join("")}<div class="demo-total">${esc(t.total)} <strong>${money(o.total_amount)}</strong></div><div class="demo-payment"><p>${esc(t.noBank)}</p>${o.status === "pending" ? `<button data-pay="1">${esc(t.pay)}</button>` : `<strong>${esc(t.paid)}</strong>`}</div><a class="demo-back" href="/d/${esc(o.short_code)}">${esc(t.back)} →</a></section>`;
    } else {
      if (!data) return;
      const count = [...cart.values()].reduce((sum, value) => sum + value, 0);
      const hero = `${header(t.shop)}<section class="commerce-hero"><p>SEOUL SCENT · CREATOR COMMERCE</p><h1>${esc(t.shop)}</h1><span>${esc(t.host)} ${esc(data.host.name)} · ${esc(data.host.platform)}</span></section><div class="demo-banner">${esc(t.banner)}</div>`;
      let body = "";
      if (view === "products") body = `<div class="demo-toolbar"><h2>${esc(t.products)} · ${data.products.length}</h2><button data-view="cart">${esc(t.cart)} (${count})</button></div><div class="commerce-product-grid">${data.products.map((p) => `<article class="commerce-product">${art(p.brand)}<div class="commerce-product-body"><small>${esc(p.brand)}</small><h3>${esc(name(p))}</h3><p class="commerce-description">${esc(p.volume || "")}</p><strong>${esc(t.demoPrice)} ${money(p.demo_price)}</strong><button data-detail="${p.id}">${esc(t.detail)} →</button></div></article>`).join("")}</div>`;
      if (view === "detail") {
        const p = data.products.find((item) => item.id === detailId);
        body = `<button class="demo-plain" data-view="products">← ${esc(t.back)}</button><div class="demo-detail">${art(p.brand)}<div><small>${esc(p.brand)}</small><h2>${esc(name(p))}</h2><p>${esc(t.volume)}: ${esc(p.volume || "—")}</p><strong>${esc(t.demoPrice)} ${money(p.demo_price)}</strong><p>${esc(t.detailNote)}</p><button data-add="${p.id}">${esc(t.add)}</button><button class="demo-secondary" data-view="cart">${esc(t.viewCart)} (${count})</button></div></div>`;
      }
      if (view === "cart" || view === "checkout") {
        const items = cartItems();
        body = `<button class="demo-plain" data-view="products">← ${esc(t.back)}</button><h2>${esc(view === "cart" ? t.cart : t.checkout)}</h2>${items.length ? items.map(({ product, quantity }) => `<div class="demo-line"><div><strong>${esc(name(product))}</strong><small>${esc(product.brand)}</small></div><div class="demo-qty"><button data-qty="${product.id}" data-delta="-1">−</button><span>${quantity}</span><button data-qty="${product.id}" data-delta="1">+</button></div><strong>${money(product.demo_price * quantity)}</strong><button class="demo-remove" data-remove="${product.id}">${esc(t.remove)}</button></div>`).join("") : `<p>${esc(t.empty)}</p>`}<div class="demo-total">${esc(t.total)} <strong>${money(total())}</strong></div>${view === "cart" ? `<div class="demo-cart-actions"><button class="demo-secondary" data-view="products">← ${esc(t.continueShopping)}</button><button class="demo-main" data-view="checkout" ${items.length ? "" : "disabled"}>${esc(t.checkout)} →</button></div>` : `<form id="demo-checkout" method="post" action="#"><h3>${esc(t.buyer)}</h3><p>${esc(t.saved)}</p><div class="demo-fields"><label>${esc(t.name)}<input name="name" required autocomplete="off"></label><label>${esc(t.phone)}<input name="phone" required inputmode="tel" autocomplete="off"></label><label>${esc(t.postal)}<input name="postal" required inputmode="numeric" autocomplete="off"></label><label>${esc(t.address)}<input name="address" required autocomplete="off"></label></div><label class="demo-agree"><input type="checkbox" name="agreed" required> ${esc(t.agree)}</label><button type="submit">${esc(t.place)}</button><p id="demo-error" role="alert"></p></form>`}`;
      }
      root.innerHTML = `${hero}<section class="demo-body">${body}</section>`;
    }
    document.getElementById("demo-language").onchange = (event) => { language = event.target.value; render(); };
  };
  root.addEventListener("click", async (event) => {
    const button = event.target.closest("button"); if (!button) return;
    if (button.dataset.detail) { detailId = Number(button.dataset.detail); view = "detail"; render(); window.scrollTo(0, 0); }
    if (button.dataset.view) { view = button.dataset.view; render(); window.scrollTo(0, 0); }
    if (button.dataset.add) { const id = Number(button.dataset.add); cart.set(id, Math.min(10, (cart.get(id) || 0) + 1)); saveCart(); view = "cart"; render(); }
    if (button.dataset.qty) { const id = Number(button.dataset.qty), next = (cart.get(id) || 0) + Number(button.dataset.delta); next <= 0 ? cart.delete(id) : cart.set(id, Math.min(10, next)); saveCart(); render(); }
    if (button.dataset.remove) { cart.delete(Number(button.dataset.remove)); saveCart(); render(); }
    if (button.dataset.pay) { button.disabled = true; try { await api(`/api/live/demo/orders/${receipt.order.order_code}/pay`, "POST", {}); receipt = await api(`/api/live/demo/orders/${receipt.order.order_code}`); render(); } catch (error) { button.disabled = false; alert(error.message); } }
  });
  root.addEventListener("submit", async (event) => {
    if (event.target.id !== "demo-checkout") return;
    event.preventDefault(); const button = event.target.querySelector("button[type=submit]"); button.disabled = true;
    try {
      const result = await api(`/api/live/demo/${short}/orders`, "POST", { agreed: true, items: cartItems().map(({ product, quantity }) => ({ product_id: product.id, quantity })) });
      cart.clear(); saveCart(); location.href = result.status_url;
    } catch (error) { document.getElementById("demo-error").textContent = error.message; button.disabled = false; }
  });
  if (isReceipt) api(`/api/live/demo/orders/${location.pathname.split("/").at(-1)}`).then((value) => { receipt = value; render(); }).catch((error) => { root.textContent = error.message; });
  else api(`/api/live/demo/${short}`).then((value) => { data = value; restoreCart(); render(); }).catch((error) => { root.textContent = error.message; });
})();
