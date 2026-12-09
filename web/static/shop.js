const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
));
const amount = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const number = new Intl.NumberFormat("vi-VN");
const products = $("#products");
const theme = $("#shop-theme");
const page = document.documentElement;
theme.setAttribute("aria-pressed", String(page.dataset.theme === "dark"));
theme.onclick = () => {
  const dark = page.dataset.theme !== "dark";
  page.dataset.theme = dark ? "dark" : "light";
  theme.setAttribute("aria-pressed", String(dark));
  try { localStorage.setItem("dad-theme", page.dataset.theme); } catch {}
};
const category = $("#category");
const cart = new Map();
let list = new Map();
let selected = { q: "", category: "", related: "" };
let ordering = false;
let offset = 0;
let generation = 0;
let orderKey;
let token = "";
let managed = [];
let expectedStock = null;
let ordersOffset = 0;

async function api(path, options = {}) {
  const response = await fetch(`/api/shop${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Vui lòng kiểm tra thông tin đã nhập.");
  return data;
}
const manage = (path = "", options = {}) => api(`/manage${path}`, {
  ...options, headers: { Authorization: `Bearer ${token}` },
});
const body = (method, data) => ({ method, body: JSON.stringify(data) });
const message = (selector, text, error = false) => {
  const el = $(selector);
  el.textContent = text;
  el.classList.toggle("alert", error);
  el.hidden = !text;
};
const titleLink = (p) => ordering ? "" : `<a href="https://www.amazon.com/dp/${encodeURIComponent(p.item_id)}" target="_blank" rel="noopener noreferrer">Xem trên Amazon</a>`;
function card(p) {
  return `<article class="card">
    <div class="photo"><span>Ảnh chưa có</span>${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" referrerpolicy="no-referrer">` : ""}</div>
    <div class="card-body"><p>${esc(p.category)}</p><h3>${esc(p.title)}</h3>
      ${ordering ? `<p><strong>${amount.format(p.price)}</strong> · ${p.stock ? `Còn ${number.format(p.stock)}` : "Hết hàng"}</p>` : ""}
      <div class="card-actions">${ordering && p.stock ? `<button type="button" data-add="${esc(p.item_id)}">Thêm vào giỏ</button>` : ""}
      <button type="button" class="secondary" data-related="${esc(p.item_id)}">Món liên quan</button>${titleLink(p)}</div></div></article>`;
}
products.addEventListener("error", (event) => {
  if (event.target instanceof HTMLImageElement) event.target.remove();
}, true);

async function load(append = false) {
  const current = ++generation;
  message("#catalog-error", "");
  products.setAttribute("aria-busy", "true");
  $("#more").disabled = true;
  try {
    const response = await api(`/products?${new URLSearchParams({ ...selected, offset: append ? offset : 0 })}`);
    if (current !== generation) return;
    ordering = response.ordering;
    $(".intro-photos").hidden = ordering;
    $("#catalog-source").textContent = ordering
      ? "Tìm món phù hợp, thêm vào giỏ và gửi đơn để cửa hàng liên hệ xác nhận."
      : "Danh mục tham khảo từ Amazon All Beauty. Bạn có thể tìm và xem sản phẩm liên quan.";
    $("#cart-link").hidden = $("#gio-hang").hidden = $("#manage-link").hidden = !ordering;
    category.innerHTML = '<option value="">Tất cả nhóm</option>' +
      response.categories.map((group) => `<option value="${esc(group)}">${esc(group)}</option>`).join("");
    category.value = selected.category;
    if (!append) {
      list = new Map();
      offset = 0;
      products.replaceChildren();
    }
    response.items.forEach((p) => list.set(p.item_id, p));
    offset += response.items.length;
    products.insertAdjacentHTML("beforeend", response.items.map(card).join(""));
    $("#count").textContent = response.total
      ? `${number.format(response.total)} sản phẩm${response.related ? " cùng nhóm, ưu tiên tên có nội dung gần nhau" : ""}`
      : "Chưa có sản phẩm phù hợp.";
    $("#more").hidden = offset >= response.total;
    renderCart();
  } catch (err) {
    if (current === generation) message("#catalog-error", err.message, true);
  } finally {
    if (current === generation) {
      products.setAttribute("aria-busy", "false");
      $("#more").disabled = false;
    }
  }
}
$("#search").onsubmit = (event) => {
  event.preventDefault();
  selected = { q: $("#query").value.trim(), category: category.value, related: "" };
  $("#result-title").textContent = "Danh mục sản phẩm";
  $("#clear-related").hidden = true;
  load();
};
$("#more").onclick = () => load(true);
$("#clear-related").onclick = () => $("#search").requestSubmit();
products.onclick = (event) => {
  const related = event.target.closest("[data-related]");
  if (related) {
    const p = list.get(related.dataset.related);
    selected = { q: "", category: "", related: p.item_id };
    $("#query").value = "";
    category.value = "";
    $("#result-title").textContent = `Món liên quan đến ${p.title}`;
    $("#clear-related").hidden = false;
    load();
    $("#result-title").scrollIntoView({ block: "center" });
  }
  const add = event.target.closest("[data-add]");
  if (add && !$("#order button").disabled) {
    const p = list.get(add.dataset.add);
    const quantity = (cart.get(p.item_id)?.quantity ?? 0) + 1;
    if (quantity > Math.min(20, p.stock) || (!cart.has(p.item_id) && cart.size >= 20)) {
      message("#order-status", "Giỏ hàng đã đạt giới hạn số lượng.", true);
      return;
    }
    cart.set(p.item_id, { ...p, quantity });
    orderKey = undefined;
    renderCart();
    message("#order-status", `Đã thêm ${p.title} vào giỏ.`);
  }
};
function renderCart() {
  const lines = [...cart.values()];
  $("#cart-link").textContent = `Giỏ hàng (${number.format(lines.reduce((sum, p) => sum + p.quantity, 0))})`;
  $("#cart").innerHTML = lines.map((p) => `<article class="row">
    <strong>${esc(p.title)}</strong><span>${amount.format(p.price)}</span>
    <label>Số lượng<input type="number" min="1" max="${Math.min(20, p.stock)}" value="${p.quantity}" data-quantity="${esc(p.item_id)}"></label>
    <button type="button" class="secondary" data-remove="${esc(p.item_id)}">Bỏ món</button></article>`).join("") +
    (lines.length ? `<p>Tạm tính <strong>${amount.format(lines.reduce((sum, p) => sum + p.price * p.quantity, 0))}</strong></p>` : "<p>Giỏ hàng đang trống.</p>");
  $("#order").hidden = !lines.length;
}
$("#cart").onchange = (event) => {
  const input = event.target.closest("[data-quantity]");
  if (!input) return;
  const p = cart.get(input.dataset.quantity);
  if (input.validity.valid && input.valueAsNumber >= 1) {
    p.quantity = input.valueAsNumber;
    orderKey = undefined;
  }
  renderCart();
};
$("#cart").onclick = (event) => {
  const remove = event.target.closest("[data-remove]");
  if (!remove) return;
  cart.delete(remove.dataset.remove);
  orderKey = undefined;
  renderCart();
};
$("#order").oninput = () => { orderKey = undefined; };
$("#order").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (form.querySelector("button").disabled || !cart.size) return;
  const values = Object.fromEntries(new FormData(form));
  const items = [...cart.values()].map(({ item_id, quantity, price }) => ({ item_id, quantity, price }));
  orderKey ||= crypto.randomUUID();
  const controls = [...form.elements, ...$("#cart").querySelectorAll("input,button")];
  controls.forEach((el) => { el.disabled = true; });
  try {
    const result = await api("/orders", body("POST", { ...values, items, key: orderKey }));
    cart.clear();
    orderKey = undefined;
    form.reset();
    message("#order-status", `Đã nhận đơn ${result.id}. Cửa hàng sẽ liên hệ để xác nhận.`);
    await load();
  } catch (err) {
    message("#order-status", err.message, true);
  } finally {
    controls.forEach((el) => { el.disabled = false; });
  }
};

$("#manage-link").onclick = () => { $("#quan-ly").hidden = false; };
if (location.hash === "#quan-ly") $("#quan-ly").hidden = false;
function editProduct(p) {
  const form = $("#product-form");
  form.reset();
  expectedStock = p?.stock ?? null;
  form.elements.item_id.readOnly = Boolean(p);
  if (p) {
    for (const name of ["item_id", "image", "title", "category", "price", "stock"]) form.elements[name].value = p[name];
    form.elements.active.checked = Boolean(p.active);
  }
  form.elements.title.focus();
}
async function refreshAdmin() {
  const data = await manage();
  ordersOffset = 0;
  managed = data.products;
  $("#inventory").innerHTML = `<details><summary>Sản phẩm đang quản lý (${managed.length})</summary><ul>${managed.map((p) =>
    `<li><button type="button" class="secondary" data-edit="${esc(p.item_id)}">${esc(p.title)} · ${esc(p.item_id)} · còn ${p.stock}</button></li>`
  ).join("")}</ul></details>`;
  renderOrders(data);
}
function renderOrders(data, append = false) {
  const state = { pending: "Chờ xác nhận", confirmed: "Đã xác nhận", cancelled: "Đã hủy" };
  const markup = data.orders.map((order) => `<article>
    <h4>${esc(order.id)} · ${state[order.status]}</h4>
    <p>${esc(order.name)} · ${esc(order.phone)} · ${amount.format(order.total)}</p>
    <ul>${order.items.map((p) => `<li>${esc(p.title)} × ${p.quantity}</li>`).join("")}</ul>
    ${order.status === "pending" ? `<div class="row"><button type="button" data-id="${esc(order.id)}" data-status="confirmed">Xác nhận</button>
    <button type="button" class="secondary" data-id="${esc(order.id)}" data-status="cancelled">Hủy và trả tồn kho</button></div>` : ""}
  </article>`).join("");
  if (append) $("#orders").insertAdjacentHTML("beforeend", markup);
  else $("#orders").innerHTML = markup || "<p>Chưa có đơn.</p>";
  ordersOffset += data.orders.length;
  $("#more-orders").hidden = !data.more;
}
$("#login").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  token = form.elements.token.value.trim();
  try {
    await refreshAdmin();
    $("#management").hidden = false;
    form.reset();
    form.hidden = true;
    message("#admin-status", "");
  } catch (err) {
    token = "";
    message("#admin-status", err.message, true);
  }
};
$("#logout").onclick = () => {
  token = "";
  managed = [];
  $("#orders").replaceChildren();
  $("#inventory").replaceChildren();
  $("#management").hidden = true;
  $("#login").hidden = false;
  message("#admin-status", "");
  $("#login input").focus();
};
$("#inventory").onclick = (event) => {
  const edit = event.target.closest("[data-edit]");
  if (edit) editProduct(managed.find((p) => p.item_id === edit.dataset.edit));
};
$("#new-product").onclick = () => editProduct(null);
$("#product-form").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const { item_id, price, stock, ...values } = Object.fromEntries(new FormData(form));
  const save = form.querySelector("button");
  save.disabled = true;
  try {
    await manage(`/products/${encodeURIComponent(item_id)}`, body("PUT", {
      ...values, price: Number(price), stock: Number(stock), active: form.elements.active.checked,
      expected_stock: expectedStock,
    }));
    form.reset();
    expectedStock = null;
    form.elements.item_id.readOnly = false;
    await Promise.all([refreshAdmin(), load()]);
    message("#admin-status", "Đã lưu sản phẩm.");
  } catch (err) {
    message("#admin-status", err.message, true);
    await refreshAdmin().catch(() => {});
  } finally {
    save.disabled = false;
  }
};
$("#refresh-orders").onclick = async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await refreshAdmin();
    message("#admin-status", "Đã làm mới đơn.");
  } catch (err) {
    message("#admin-status", err.message, true);
  } finally {
    button.disabled = false;
  }
};
$("#more-orders").onclick = async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const data = await manage(`?offset=${ordersOffset}`);
    renderOrders(data, true);
  } catch (err) {
    message("#admin-status", err.message, true);
  } finally {
    button.disabled = false;
  }
};
$("#orders").onclick = async (event) => {
  const button = event.target.closest("[data-status]");
  if (!button) return;
  const status = button.dataset.status;
  if (!window.confirm(status === "confirmed" ? "Xác nhận đơn hàng này?" : "Hủy đơn và trả sản phẩm về kho?")) return;
  const buttons = button.parentElement.querySelectorAll("button");
  buttons.forEach((item) => { item.disabled = true; });
  try {
    await manage(`/orders/${encodeURIComponent(button.dataset.id)}`, body("PATCH", { status }));
    await Promise.all([refreshAdmin(), load()]);
    message("#admin-status", status === "confirmed" ? "Đã xác nhận đơn." : "Đã hủy đơn và trả tồn kho.");
  } catch (err) {
    message("#admin-status", err.message, true);
  } finally {
    buttons.forEach((item) => { item.disabled = false; });
  }
};
load();
