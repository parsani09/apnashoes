const $ = selector => document.querySelector(selector);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value || 0);
async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...options });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(data?.error || 'Request failed.');
  return data;
}
function showError(error) {
  if (error.message.includes('sign in') || error.message.includes('Administrator access')) location.href = '/admin/login.html';
  document.querySelectorAll('.admin-message').forEach(node => { node.textContent = error.message; });
}
async function adminLogin() {
  const form = $('#admin-login-form');
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = $('.form-message');
    try {
      const data = await api('/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      if (data.user.role !== 'admin') {
        await api('/auth/logout', { method: 'POST' });
        throw new Error('This account does not have administrator access.');
      }
      location.href = '/admin/dashboard.html';
    } catch (error) { message.textContent = error.message; }
  });
}
async function dashboard() {
  const root = $('#admin-stats');
  if (!root) return;
  try {
    const { stats, recentOrders } = await api('/admin/overview');
    root.innerHTML = [['REVENUE', money(stats.revenue)], ['ORDERS', stats.orders], ['PRODUCTS', stats.products], ['CUSTOMERS', stats.customers], ['PENDING ORDERS', stats.pendingOrders], ['LOW STOCK VARIANTS', stats.lowStock]].map(([label, value]) => `<article class="stat-card"><small>${label}</small><strong>${value}</strong></article>`).join('');
    $('#recent-orders').innerHTML = ordersTable(recentOrders, false);
  } catch (error) { showError(error); }
}
function ordersTable(orders, editable = true) {
  if (!orders.length) return '<p class="admin-message">No orders have been placed yet.</p>';
  return `<table class="admin-table"><thead><tr><th>ORDER</th><th>CUSTOMER</th><th>TOTAL</th><th>PAYMENT</th><th>STATUS</th>${editable ? '<th>UPDATE</th>' : ''}</tr></thead><tbody>${orders.map(order => `<tr><td>${escapeHTML(order.orderNumber)}<small>${new Date(order.createdAt).toLocaleDateString()}</small></td><td>${escapeHTML(order.user?.name || 'Customer')}<small>${escapeHTML(order.user?.email || '')}</small></td><td>${money(order.total)}</td><td>${escapeHTML(order.paymentStatus)}</td><td>${escapeHTML(order.orderStatus.replaceAll('_', ' '))}</td>${editable ? `<td><select data-order-status="${escapeHTML(order._id)}"><option value="">Change status</option>${['processing','shipped','out_for_delivery','delivered','cancelled'].map(status => `<option value="${status}">${status.replaceAll('_', ' ')}</option>`).join('')}</select></td>` : ''}</tr>`).join('')}</tbody></table>`;
}
async function products() {
  const root = $('#admin-products');
  if (!root) return;
  try {
    const { products: items } = await api('/admin/products');
    root.innerHTML = items.length ? `<table class="admin-table"><thead><tr><th>PRODUCT</th><th>SKU / CATEGORY</th><th>PRICE</th><th>STOCK</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${items.map(item => `<tr><td>${escapeHTML(item.name)}<small>${escapeHTML(item.slug)}</small></td><td>${escapeHTML(item.sku)}<small>${escapeHTML(item.category)}</small></td><td><input aria-label="Price for ${escapeHTML(item.name)}" type="number" min="0" step="1" value="${item.price}" data-price="${item._id}"></td><td>${item.variants.reduce((sum, variant) => sum + variant.stock, 0)}<small>${item.variants.length} variants</small></td><td>${escapeHTML(item.status)}</td><td><button data-save-price="${item._id}">SAVE PRICE</button> <button data-delete-product="${item._id}">${item.status === 'archived' ? 'ARCHIVED' : 'DELETE'}</button></td></tr>`).join('')}</tbody></table>` : '<p class="admin-message">No products yet. Add the first shoe to start your collection.</p>';
    root.querySelectorAll('[data-save-price]').forEach(button => button.addEventListener('click', async () => {
      const price = Number(root.querySelector(`[data-price="${button.dataset.savePrice}"]`).value);
      try { await api(`/admin/products/${button.dataset.savePrice}`, { method: 'PATCH', body: JSON.stringify({ price }) }); button.textContent = 'SAVED'; }
      catch (error) { showError(error); }
    }));
    root.querySelectorAll('[data-delete-product]').forEach(button => button.addEventListener('click', async () => {
      if (button.textContent === 'ARCHIVED' || !window.confirm('Delete this product? Ordered items will be retained in the order history.')) return;
      try { await api(`/admin/products/${button.dataset.deleteProduct}`, { method: 'DELETE' }); await products(); }
      catch (error) { showError(error); }
    }));
  } catch (error) { showError(error); }
}
async function productForm() {
  const form = $('#product-form');
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = $('.admin-message');
    const values = Object.fromEntries(new FormData(form));
    let variants;
    try { variants = JSON.parse(values.variants); if (!Array.isArray(variants)) throw new Error(); }
    catch { message.textContent = 'Variants must be a valid JSON array.'; return; }
    const body = {
      ...values,
      price: Number(values.price),
      salePrice: values.salePrice ? Number(values.salePrice) : null,
      images: values.images.split('\n').map(url => url.trim()).filter(Boolean),
      variants,
      featured: form.elements.featured.checked,
      newArrival: form.elements.newArrival.checked
    };
    try {
      const { product } = await api('/admin/products', { method: 'POST', body: JSON.stringify(body) });
      location.href = `/admin/products.html?created=${encodeURIComponent(product.name)}`;
    } catch (error) { message.textContent = error.message; }
  });
}
async function orders() {
  const root = $('#admin-orders');
  if (!root) return;
  try {
    const { orders: items } = await api('/admin/orders');
    root.innerHTML = ordersTable(items);
    root.querySelectorAll('[data-order-status]').forEach(select => select.addEventListener('change', async () => {
      if (!select.value) return;
      if (select.value === 'cancelled' && !window.confirm('Cancel this order and return its items to inventory?')) { select.value = ''; return; }
      try { await api(`/admin/orders/${select.dataset.orderStatus}`, { method: 'PATCH', body: JSON.stringify({ orderStatus: select.value }) }); location.reload(); }
      catch (error) { showError(error); select.value = ''; }
    }));
  } catch (error) { showError(error); }
}
async function customers() {
  const root = $('#admin-customers');
  if (!root) return;
  try {
    const { customers: items } = await api('/admin/customers');
    root.innerHTML = items.length ? `<table class="admin-table"><thead><tr><th>NAME</th><th>EMAIL</th><th>STATUS</th><th>JOINED</th></tr></thead><tbody>${items.map(user => `<tr><td>${escapeHTML(user.name)}</td><td>${escapeHTML(user.email)}</td><td>${escapeHTML(user.status)}</td><td>${new Date(user.createdAt).toLocaleDateString()}</td></tr>`).join('')}</tbody></table>` : '<p class="admin-message">No customers yet.</p>';
  } catch (error) { showError(error); }
}
async function reviews() {
  const root = $('#admin-reviews');
  if (!root) return;
  try {
    const { reviews: items } = await api('/admin/reviews');
    root.innerHTML = items.length ? `<table class="admin-table"><thead><tr><th>PRODUCT</th><th>CUSTOMER</th><th>RATING</th><th>VERIFIED</th><th>REVIEW</th></tr></thead><tbody>${items.map(review => `<tr><td>${escapeHTML(review.product?.name || 'Product removed')}</td><td>${escapeHTML(review.user?.name || 'Customer')}</td><td>${'★'.repeat(review.rating)}</td><td>${review.verifiedPurchase ? 'YES' : 'NO'}</td><td>${escapeHTML(review.comment)}</td></tr>`).join('')}</tbody></table>` : '<p class="admin-message">No customer reviews yet.</p>';
  } catch (error) { showError(error); }
}
document.addEventListener('DOMContentLoaded', () => {
  adminLogin(); dashboard(); products(); productForm(); orders(); customers(); reviews();
  document.querySelectorAll('.logout-button').forEach(button => button.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST' });
    location.href = '/admin/login.html';
  }));
});
