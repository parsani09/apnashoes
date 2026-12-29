const CART_KEY = 'apnashoes_cart_v1';
const $ = (selector, root = document) => root.querySelector(selector);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value || 0);
const cart = () => {
  try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { return []; }
};
const saveCart = value => {
  localStorage.setItem(CART_KEY, JSON.stringify(value));
  updateCartCount();
};
let toastTimeout;
function toast(message) {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.classList.add('visible');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => node.classList.remove('visible'), 2600);
}
async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(data?.error || 'Something went wrong.');
  return data;
}
function updateCartCount() {
  const count = cart().reduce((sum, item) => sum + item.quantity, 0);
  document.querySelectorAll('#cart-count').forEach(node => { node.textContent = count; });
}
function productCard(product) {
  const price = product.salePrice != null && product.salePrice < product.price ? product.salePrice : product.price;
  const image = product.images?.[0] || '/assets/shoe-placeholder.svg';
  const sizes = [...new Set((product.variants || []).filter(variant => variant.stock > 0).map(variant => variant.size))];
  const colors = [...new Set((product.variants || []).filter(variant => variant.stock > 0).map(variant => variant.color))];
  return `<article class="product-card" data-product="${escapeHTML(product.id || product._id)}">
    <a class="product-image" href="/product.html?slug=${encodeURIComponent(product.slug)}">
      <img src="${escapeHTML(image)}" alt="${escapeHTML(product.name)}" loading="lazy">
      ${product.newArrival ? '<span class="product-tag">NEW ARRIVAL</span>' : ''}
      <button class="product-heart" type="button" aria-label="Add to wishlist" data-wishlist="${escapeHTML(product.id || product._id)}">♡</button>
      <button class="quick-add" type="button" data-quick-add="${escapeHTML(product.slug)}">${sizes.length ? 'CHOOSE A SIZE ↗' : 'VIEW DETAILS ↗'}</button>
    </a>
    <div class="product-meta"><div><h3><a href="/product.html?slug=${encodeURIComponent(product.slug)}">${escapeHTML(product.name)}</a></h3><p>${escapeHTML(product.category)}${colors.length ? ` · ${colors.length} colour${colors.length === 1 ? '' : 's'}` : ''}${product.ratingCount ? ` · ★ ${Number(product.ratingAverage).toFixed(1)} (${product.ratingCount})` : ''}</p></div><span class="product-price">${money(price)}</span></div>
  </article>`;
}
async function loadProducts() {
  const featured = $('#featured-products');
  const listing = $('#shop-products');
  if (!featured && !listing) return;
  const params = new URLSearchParams(location.search);
  const sort = $('#sort-products')?.value || params.get('sort') || 'newest';
  const search = $('#search-products')?.value || params.get('q') || '';
  const category = params.get('category');
  const query = new URLSearchParams({ sort, limit: featured ? '4' : '48' });
  if (featured) query.set('featured', 'true');
  if (search) query.set('q', search);
  if (category) query.set('category', category);
  const target = featured || listing;
  try {
    const { products, pagination } = await api(`/products?${query}`);
    target.innerHTML = products.length ? products.map(productCard).join('') : `<div class="empty-products">Our next drop is on its way. Add products from the admin dashboard to see the live collection here.</div>`;
    if ($('#product-count')) $('#product-count').textContent = `${pagination.total} PAIR${pagination.total === 1 ? '' : 'S'}`;
    bindCards(target);
    if (featured && products[0]?.model3D) {
      const viewer = $('#shoe-viewer');
      const note = $('.viewer-note');
      if (note) note.textContent = `INTERACTIVE 3D VIEW · ${products[0].name.toUpperCase()}`;
      loadViewer(viewer, products[0].model3D);
    }
  } catch (error) {
    target.innerHTML = `<div class="empty-products">${escapeHTML(error.message)} Try refreshing in a moment.</div>`;
  }
}
function bindCards(root) {
  root.querySelectorAll('[data-quick-add]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault();
    location.href = `/product.html?slug=${encodeURIComponent(button.dataset.quickAdd)}`;
  }));
  root.querySelectorAll('[data-wishlist]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault();
    try {
      const result = await api(`/commerce/wishlist/${button.dataset.wishlist}`, { method: 'POST' });
      button.classList.toggle('saved', result.saved);
      button.textContent = result.saved ? '♥' : '♡';
      toast(result.saved ? 'Saved to your wishlist.' : 'Removed from your wishlist.');
    } catch (error) { toast(error.message === 'Please sign in to continue.' ? 'Sign in to save your favourites.' : error.message); }
  }));
}
function addToCart(product, size, color) {
  const items = cart();
  const current = items.find(item => item.productId === (product.id || product._id) && item.size === size && item.color === color);
  const variant = product.variants.find(item => item.size === size && item.color === color);
  if (!variant || !variant.stock || (current?.quantity || 0) >= variant.stock) return toast('That size and colour has reached its available stock.');
  if (current) current.quantity += 1;
  else items.push({ productId: product.id || product._id, slug: product.slug, name: product.name, image: product.images?.[0] || '/assets/shoe-placeholder.svg', price: product.salePrice != null && product.salePrice < product.price ? product.salePrice : product.price, size, color, quantity: 1, stock: variant.stock });
  saveCart(items);
  toast(`${product.name} added to your bag.`);
  syncCart();
}
async function syncCart() {
  try {
    await api('/auth/me');
    await api('/commerce/cart', { method: 'PUT', body: JSON.stringify({ items: cart() }) });
  } catch (error) {
    if (error.message !== 'Please sign in to continue.') toast(error.message);
  }
}
async function loadProduct() {
  const root = $('#product-detail');
  if (!root) return;
  const slug = new URLSearchParams(location.search).get('slug');
  if (!slug) { root.innerHTML = '<div class="empty-products">Choose a shoe from the collection to see its details.</div>'; return; }
  try {
    const { product, reviews } = await api(`/products/${encodeURIComponent(slug)}`);
    document.title = `${product.name} — APNASHOES®`;
    const images = (product.images?.length ? product.images : ['/assets/shoe-placeholder.svg']).slice(0, 4);
    const sizes = [...new Set(product.variants.map(item => item.size))];
    const colors = [...new Set(product.variants.map(item => item.color))];
    const price = product.salePrice != null && product.salePrice < product.price ? product.salePrice : product.price;
    root.innerHTML = `<div class="product-layout"><div class="product-gallery">${images.map((src, i) => `<img src="${escapeHTML(src)}" alt="${escapeHTML(product.name)}${i ? ` view ${i + 1}` : ''}" ${i ? 'loading="lazy"' : ''}>`).join('')}${product.model3D ? '<div class="product-model" id="product-model" data-model="' + escapeHTML(product.model3D) + '"></div>' : ''}</div><section class="product-info"><span class="eyebrow">${escapeHTML(product.category)} / ${escapeHTML(product.brand)}</span><h1>${escapeHTML(product.name)}</h1><div class="detail-price">${money(price)} ${price < product.price ? `<del>${money(product.price)}</del>` : ''}</div><p>${escapeHTML(product.description)}</p><div class="variant-label">COLOUR — <span id="selected-colour">${escapeHTML(colors[0] || '—')}</span></div><div class="variant-options" id="color-options">${colors.map((color, i) => `<button type="button" data-color="${escapeHTML(color)}" class="${i ? '' : 'selected'}">${escapeHTML(color)}</button>`).join('')}</div><div class="variant-label">SIZE — SELECT YOUR SIZE</div><div class="variant-options" id="size-options">${sizes.map(size => `<button type="button" data-size="${escapeHTML(size)}">${escapeHTML(size)}</button>`).join('')}</div><button class="button button-dark" id="add-product-cart" type="button">ADD TO BAG <span>↗</span></button><div class="product-stock" id="stock-message">Choose a size to check availability.</div></section></div><section class="product-reviews"><span class="eyebrow">FROM THE COMMUNITY</span><h2>THE WORD ON THESE.</h2>${reviews.length ? reviews.map(review => `<article class="review-row"><strong>${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)} · ${escapeHTML(review.user?.name || 'Customer')}${review.verifiedPurchase ? ' · VERIFIED PURCHASE' : ''}</strong><p>${escapeHTML(review.comment)}</p></article>`).join('') : '<p class="product-stock">No customer reviews yet.</p>'}<form id="review-form" class="review-form"><label>YOUR RATING<select name="rating" required><option value="">Choose a rating</option><option value="5">★★★★★</option><option value="4">★★★★</option><option value="3">★★★</option><option value="2">★★</option><option value="1">★</option></select></label><label>YOUR REVIEW<textarea name="comment" rows="4" maxlength="2000" required></textarea></label><button class="button button-dark" type="submit">SUBMIT REVIEW ↗</button><p class="form-message" aria-live="polite"></p></form></section>`;
    initializeProductOptions(product, colors);
    if (product.model3D) loadViewer($('#product-model'), product.model3D);
    $('#review-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = $('.form-message', form);
      try {
        await api(`/reviews/${product.id || product._id}`, { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(form))) });
        message.textContent = 'Thanks for sharing your review.';
        setTimeout(loadProduct, 800);
      } catch (error) {
        message.textContent = error.message === 'Please sign in to continue.' ? 'Sign in to leave a review.' : error.message;
      }
    });
  } catch (error) { root.innerHTML = `<div class="empty-products">${escapeHTML(error.message)}</div>`; }
}
function initializeProductOptions(product, colors) {
  let color = colors[0] || '';
  let size = '';
  const sizeButtons = [...document.querySelectorAll('[data-size]')];
  const refreshStock = () => {
    const variant = product.variants.find(item => item.color === color && item.size === size);
    const message = $('#stock-message');
    if (message) message.textContent = !size ? 'Choose a size to check availability.' : variant?.stock ? `${variant.stock} available in this size.` : 'This size and colour is unavailable.';
    const add = $('#add-product-cart');
    if (add) add.disabled = !variant?.stock;
  };
  document.querySelectorAll('[data-color]').forEach(button => button.addEventListener('click', () => {
    color = button.dataset.color;
    $('#selected-colour').textContent = color;
    document.querySelectorAll('[data-color]').forEach(option => option.classList.toggle('selected', option === button));
    sizeButtons.forEach(option => {
      const variant = product.variants.find(item => item.color === color && item.size === option.dataset.size);
      option.disabled = !variant || variant.stock < 1;
      option.classList.toggle('selected', option.dataset.size === size && !option.disabled);
    });
    refreshStock();
  }));
  sizeButtons.forEach(button => button.addEventListener('click', () => {
    size = button.dataset.size;
    sizeButtons.forEach(option => option.classList.toggle('selected', option === button));
    refreshStock();
  }));
  const add = $('#add-product-cart');
  add.addEventListener('click', () => {
    if (!size) return toast('Choose your size first.');
    addToCart(product, size, color);
  });
  document.querySelectorAll('[data-color]')[0]?.click();
  refreshStock();
}
async function loadViewer(container, modelUrl) {
  if (!container || container.dataset.viewerLoaded || window.matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return;
  const initialize = async () => {
  try {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#252523');
    const camera = new THREE.PerspectiveCamera(34, container.clientWidth / container.clientHeight, .1, 100);
    camera.position.set(0, 1.2, 4.2);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    container.replaceChildren(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x363633, 2));
    const light = new THREE.DirectionalLight(0xffffff, 3);
    light.position.set(2, 4, 3);
    light.castShadow = true;
    scene.add(light);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.3, 48), new THREE.MeshStandardMaterial({ color: 0x323230, roughness: .88 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -.5;
    floor.receiveShadow = true;
    scene.add(floor);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = .6;
    controls.minDistance = 2.5;
    controls.maxDistance = 6;
    controls.target.set(0, .1, 0);
    const gltf = await new GLTFLoader().loadAsync(modelUrl);
    gltf.scene.traverse(node => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
    const bounds = new THREE.Box3().setFromObject(gltf.scene);
    const size = bounds.getSize(new THREE.Vector3());
    const maxDimension = Math.max(size.x, size.y, size.z);
    if (maxDimension > 0) gltf.scene.scale.setScalar(2.3 / maxDimension);
    bounds.setFromObject(gltf.scene);
    gltf.scene.position.sub(bounds.getCenter(new THREE.Vector3()));
    scene.add(gltf.scene);
    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    new ResizeObserver(resize).observe(container);
    let frame = 0;
    let inViewport = false;
    const animate = () => {
      if (!inViewport || document.hidden) { frame = 0; return; }
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    const observer = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      if (inViewport && !document.hidden && !frame) animate();
      else if (!inViewport || document.hidden) { cancelAnimationFrame(frame); frame = 0; }
    });
    observer.observe(container);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
      else if (inViewport && !frame) animate();
    });
    container.dataset.viewerLoaded = 'true';
  } catch (error) {
    console.error('Unable to load product model:', error);
    container.innerHTML = '<p class="viewer-placeholder">This 3D model could not be loaded.</p>';
  }
  };
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); initialize(); }
    }, { rootMargin: '150px' });
    observer.observe(container);
  } else initialize();
}
async function newsletter() {
  const form = $('#newsletter-form');
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const data = await api('/store/newsletter', { method: 'POST', body: JSON.stringify({ email: $('#newsletter-email').value }) });
      $('#newsletter-message').textContent = data.message;
      form.reset();
    } catch (error) { $('#newsletter-message').textContent = error.message; }
    finally { button.disabled = false; }
  });
}
async function authentication() {
  const login = $('#login-form');
  const register = $('#register-form');
  for (const [form, path] of [[login, '/auth/login'], [register, '/auth/register']]) {
    if (!form) continue;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const message = $('.form-message', form);
      const submit = $('button[type="submit"]', form);
      submit.disabled = true;
      message.textContent = '';
      try {
        await api(path, { method: 'POST', body: JSON.stringify(data) });
        if (path.endsWith('register')) {
          message.textContent = 'Your account is ready. Sign in to continue.';
          setTimeout(() => { location.href = '/login.html'; }, 800);
        } else {
          await syncCart();
          location.href = '/account.html';
        }
      } catch (error) { message.textContent = error.message; }
      finally { submit.disabled = false; }
    });
  }
}
function renderCart() {
  const root = $('#cart-content');
  if (!root) return;
  const items = cart();
  if (!items.length) {
    root.innerHTML = '<div class="empty-cart"><h2>Nothing here just yet.</h2><p>Your next favourite pair is waiting.</p><a class="button button-dark" href="/shop.html">EXPLORE THE COLLECTION ↗</a></div>';
    return;
  }
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  root.innerHTML = `<div class="cart-layout"><div>${items.map((item, index) => `<article class="cart-item"><a href="/product.html?slug=${encodeURIComponent(item.slug)}"><img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.name)}"></a><div><h3>${escapeHTML(item.name)}</h3><p>${escapeHTML(item.color)} · SIZE ${escapeHTML(item.size)}</p><div class="cart-quantity"><button data-quantity="${index}" data-change="-1" aria-label="Decrease quantity">−</button><span>${item.quantity}</span><button data-quantity="${index}" data-change="1" aria-label="Increase quantity">+</button></div><button data-remove="${index}">Remove</button></div><strong>${money(item.price * item.quantity)}</strong></article>`).join('')}</div><aside class="cart-summary"><h2>THE SUMMARY</h2><div><span>Subtotal</span><strong>${money(subtotal)}</strong></div><div><span>Delivery</span><span>Calculated at checkout</span></div><div><span>Total</span><strong>${money(subtotal)}</strong></div><a class="button button-dark" href="/checkout.html">CONTINUE TO CHECKOUT ↗</a></aside></div>`;
  root.querySelectorAll('[data-quantity]').forEach(button => button.addEventListener('click', () => {
    const list = cart();
    const item = list[Number(button.dataset.quantity)];
    item.quantity = Math.max(0, Math.min(item.stock, item.quantity + Number(button.dataset.change)));
    saveCart(list.filter(entry => entry.quantity > 0));
    syncCart();
    renderCart();
  }));
  root.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => {
    saveCart(cart().filter((_item, index) => index !== Number(button.dataset.remove)));
    syncCart();
    renderCart();
  }));
}
async function refreshCartPrices() {
  try {
    const { items } = await api('/commerce/cart');
    if (!items.length) return;
    saveCart(items.map(item => ({
      productId: item.product.id,
      slug: item.product.slug,
      name: item.product.name,
      image: item.product.image || '/assets/shoe-placeholder.svg',
      price: item.product.price,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
      stock: item.product.stock
    })));
  } catch (error) {
    if (error.message !== 'Please sign in to continue.') toast(error.message);
  }
}
async function wishlistPage() {
  const root = $('#wishlist-products');
  if (!root) return;
  try {
    const { products } = await api('/commerce/wishlist');
    root.innerHTML = products.length ? products.map(productCard).join('') : '<div class="empty-products">Your wishlist is empty. Save a pair that feels like you.</div>';
    bindCards(root);
  } catch {
    root.innerHTML = '<div class="empty-products">Sign in to see your saved pairs. <a href="/login.html">Sign in ↗</a></div>';
  }
}
async function accountPage() {
  const root = $('#account-content');
  if (!root) return;
  try {
    const [{ user }, { orders }] = await Promise.all([api('/auth/me'), api('/commerce/orders')]);
    root.innerHTML = `<h2>Good to see you, ${escapeHTML(user.name)}.</h2><p>${escapeHTML(user.email)}</p><button id="logout-button">SIGN OUT</button><h2 style="margin-top:36px">YOUR ORDERS</h2>${orders.length ? orders.map(order => `<article class="review-row"><strong>${escapeHTML(order.orderNumber)} · ${escapeHTML(order.orderStatus.replaceAll('_', ' ').toUpperCase())}</strong><p>${order.items.map(item => escapeHTML(item.name)).join(', ')} · ${money(order.total)}</p>${order.trackingNumber ? `<p>Tracking: ${escapeHTML(order.trackingNumber)}</p>` : ''}</article>`).join('') : '<p>No orders yet. Your next pair is out there.</p>'}`;
    $('#logout-button').addEventListener('click', async () => { await api('/auth/logout', { method: 'POST' }); location.href = '/'; });
  } catch { root.innerHTML = '<p>Sign in to view your profile and order history.</p><a class="button button-dark" href="/login.html">SIGN IN ↗</a>'; }
}
async function checkoutPage() {
  const form = $('#checkout-form');
  const summary = $('#checkout-summary');
  if (!form || !summary) return;
  const message = $('.form-message', form);
  const submit = $('button[type="submit"]', form);
  await refreshCartPrices();
  const items = cart();
  if (!items.length) {
    summary.innerHTML = '<h2>YOUR BAG IS EMPTY</h2><a class="button button-dark" href="/shop.html">SHOP THE COLLECTION ↗</a>';
    submit.disabled = true;
    return;
  }
  try {
    const [{ user }, options] = await Promise.all([api('/auth/me'), api('/store/checkout-options')]);
    $('input[name="name"]', form).value = user.name;
    const methods = $('#payment-method');
    methods.innerHTML = [
      options.razorpay ? '<option value="razorpay">Online payment (Razorpay)</option>' : '',
      options.cashOnDelivery ? '<option value="cod">Cash on delivery</option>' : ''
    ].filter(Boolean).join('');
    if (!methods.options.length) {
      message.textContent = 'Checkout is unavailable until a real payment method is configured by the store.';
      submit.disabled = true;
    }
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const delivery = subtotal >= 150 ? 0 : 12;
    summary.innerHTML = `<h2>THE SUMMARY</h2>${items.map(item => `<div><span>${escapeHTML(item.name)} × ${item.quantity}</span><strong>${money(item.price * item.quantity)}</strong></div>`).join('')}<div><span>Delivery</span><strong>${delivery ? money(delivery) : 'FREE'}</strong></div><div><span>Total</span><strong>${money(subtotal + delivery)}</strong></div>`;
  } catch {
    message.innerHTML = 'Please <a href="/login.html">sign in</a> before checkout.';
    submit.disabled = true;
    return;
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    message.textContent = 'Checking stock and creating your order…';
    try {
      await api('/commerce/cart', { method: 'PUT', body: JSON.stringify({ items: cart() }) });
      const address = Object.fromEntries(new FormData(form));
      const paymentMethod = address.paymentMethod;
      delete address.paymentMethod;
      const { order, payment } = await api('/commerce/orders', { method: 'POST', body: JSON.stringify({ address, paymentMethod }) });
      if (payment) {
        if (!window.Razorpay) {
          await api(`/commerce/orders/${order.id}/cancel-payment`, { method: 'POST' }).catch(() => {});
          throw new Error('The payment service could not be loaded. Your unpaid order was cancelled.');
        }
        const checkout = new window.Razorpay({
          key: payment.keyId,
          order_id: payment.orderId,
          amount: payment.amount,
          currency: payment.currency,
          name: 'APNASHOES',
          description: `Order ${order.orderNumber}`,
          handler: async result => {
            try {
              await api(`/commerce/orders/${order.id}/verify-payment`, { method: 'POST', body: JSON.stringify(result) });
              saveCart([]);
              location.href = `/account.html?order=${encodeURIComponent(order.orderNumber)}`;
            } catch (error) { message.textContent = error.message; submit.disabled = false; }
          },
          modal: { ondismiss: async () => {
            await api(`/commerce/orders/${order.id}/cancel-payment`, { method: 'POST' }).catch(() => {});
            message.textContent = 'Payment cancelled. Your order was not placed.';
            submit.disabled = false;
          } }
        });
        checkout.open();
      } else {
        saveCart([]);
        message.textContent = `Order ${order.orderNumber} placed. Payment is due on delivery.`;
        submit.disabled = true;
      }
    } catch (error) { message.textContent = error.message; submit.disabled = false; }
  });
}
function navMenu() {
  const button = $('.menu-toggle');
  const nav = $('.main-nav');
  if (!button || !nav) return;
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!open));
    nav.classList.toggle('open', !open);
  });
}
function animatePage() {
  if (!window.gsap || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const gsap = window.gsap;
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);
  gsap.from('.reveal', { y: 25, opacity: 0, duration: .75, stagger: .1, ease: 'power3.out', clearProps: 'all' });
  gsap.utils.toArray('.section-heading, .category-card, .story-copy, .newsletter-section').forEach(node => {
    gsap.from(node, { y: 24, opacity: 0, duration: .7, ease: 'power2.out', scrollTrigger: { trigger: node, start: 'top 87%' } });
  });
}
document.addEventListener('DOMContentLoaded', () => {
  updateCartCount();
  $('#year') && ($('#year').textContent = new Date().getFullYear());
  navMenu();
  loadProducts();
  loadProduct();
  renderCart();
  if ($('#cart-content')) refreshCartPrices().then(renderCart);
  wishlistPage();
  newsletter();
  authentication();
  accountPage();
  checkoutPage();
  $('#sort-products')?.addEventListener('change', loadProducts);
  $('#search-products')?.addEventListener('input', () => {
    clearTimeout(window.searchDelay);
    window.searchDelay = setTimeout(loadProducts, 250);
  });
  animatePage();
});
