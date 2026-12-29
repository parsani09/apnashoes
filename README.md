# APNASHOES®

**STEP INTO YOUR WORLD.** A footwear-only storefront and commerce API with an editorial storefront, responsive product catalogue, 3D GLB viewer support, customer accounts, server-validated carts, checkout, and role-protected store administration.

## Run locally

Requirements: Node.js 20+ and MongoDB.

```sh
npm install
cp .env.example .env
```

Set `MONGODB_URI` and a random `JWT_SECRET` of at least 32 characters in `.env`, then start MongoDB and run:

```sh
npm run seed:admin
npm run dev
```

Open `http://localhost:3000`. The admin console is at `/admin/login.html`. Set `ADMIN_EMAIL` and a password of at least 14 characters before running the seed command. Do not expose `.env` or use development cookie settings in production.

## Store setup

Add shoes in **Admin → Products → Add product**. Product images and optional GLB/GLTF models are stored as URLs; the interactive Three.js viewer only appears when a real model URL is provided. Products, live inventory, cart validation, customer accounts, reviews, and orders are stored in MongoDB. Historical orders preserve the item name, selected variant, and price from the time of purchase.

Checkout is intentionally unavailable until a real payment method is configured. Razorpay checkout is enabled only when both Razorpay secrets are present; payment is marked paid only after the server verifies the provider signature. Cash on delivery can be enabled explicitly with `COD_ENABLED=true`. Optional SMTP settings enable transactional welcome, order, payment, and order-status emails; delivery is not reported as successful if SMTP is absent or fails.

## API outline

- `GET /api/products` and `GET /api/products/:slug` — active catalogue and product reviews.
- `/api/auth/*` — registration, login, logout, and current session using an HttpOnly cookie.
- `/api/commerce/*` — customer cart, wishlist, orders, and server-side checkout/payment verification.
- `POST /api/reviews/:productId` — customer review submission with delivered-order purchase verification.
- `/api/admin/*` — role-protected store overview, product, inventory, order, customer, and review management.
- `POST /api/store/newsletter` — validated newsletter subscription.

## Current implementation scope

This repository provides the initial working storefront and commerce foundation. Features not implemented yet include email verification and password reset, address book and customer suspension controls, coupons, FAQ/banner/store settings management, image uploads, cancellation refunds, and automated email retry/webhook processing. Do not treat these as available until implemented and configured.

Run `npm test` for the focused utility tests.
