
# Online Auction Coursework (Node.js + PostgreSQL)

Simple online-auction backend for DB coursework.

The system models:

- users (buyers / sellers),
- product listings,
- completed transactions,
- reviews,
- analytics over sales.

Everything is wired on top of PostgreSQL using Prisma ORM and tested against a real Postgres instance.

> Author: Кравчук Максим  
> (group / variant: see course journal)

---

## Tech stack

- **Language:** Node.js 20 (ESM, built-in `node:test`)
- **Database:** PostgreSQL 16
- **ORM:** Prisma 6 (`@prisma/client`)
- **DB driver / adapter:** `pg`
- **Tests:** Node’s built-in test runner (`node:test`)
- **Containerization:** Docker, `docker-compose`

---

## Setup

### 1. Prerequisites

- Node.js **≥ 20**
- Docker + Docker Compose
- `psql` (optional, for manual DB ops)

### 2. Environment

For local (non-docker) dev the app expects `DATABASE_URL` in `.env`.

Example `.env`:

```env
# local dev DB
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/coursework?schema=public"

# optional helper for tests (not required, tests override this anyway)
TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/coursework_test?schema=public"
```

Inside Docker the `DATABASE_URL` comes from `docker-compose.yml` and uses `db` as hostname, not `localhost`.

---

## Running with Docker

The repo contains:

- `Dockerfile` – image for the Node app
- `docker-compose.yml` – Postgres + app stack

### 1. Start Postgres

```bash
docker compose up -d db
```

This runs a Postgres container named `coursework-postgres` with:

- user: `postgres`
- password: `postgres`
- database: `coursework`
- port: `5432` on host

### 2. Apply migrations to the dev DB

From the host (in project root):

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/coursework?schema=public"   npx prisma migrate deploy
```

### 3. Build and start the app container

```bash
docker compose up -d app
```

The HTTP API will be available at:  
`http://localhost:3000`

Check logs:

```bash
docker compose logs app
```

---

## Running locally (without Docker)

1. Start Postgres on your machine and create DBs:

   ```bash
   createdb coursework
   createdb coursework_test
   ```

2. Put dev `DATABASE_URL` into `.env` (see section above).

3. Apply migrations to both DBs:

   ```bash
   # dev DB
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/coursework?schema=public"      npx prisma migrate dev --name init

   # test DB
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/coursework_test?schema=public"      npx prisma migrate deploy
   ```

4. Run the dev server:

   ```bash
   npm run dev
   ```

Server will listen on `http://localhost:3000`.

---

## Running tests

Tests run against a **separate** Postgres DB (`coursework_test`).

### 1. Ensure the test DB exists

```bash
createdb coursework_test
```

### 2. Apply migrations to the test DB

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/coursework_test?schema=public"   npx prisma migrate deploy
```

### 3. Run the test suite

```bash
npm test
```

`package.json` uses:

```json
"test": "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/coursework_test?schema=public node --test --test-concurrency=1"
```

Notes:

- Tests use a real Postgres instance (no mocks).
- `test/helpers/testDb.js` truncates all tables and resets sequences before each test.
- We run tests with `--test-concurrency=1` to avoid race conditions on a single shared DB.

The tests cover:

- `productService` – create / update / deactivate / list products.
- `purchaseService` – purchase flow:
  - create transaction,
  - link buyer/seller in `user_transaction`,
  - mark product as inactive.
- `analyticsService` – OLAP-style queries:
  - top buyers by total spent,
  - per-category sales and revenue stats,
  - “unsold but highly rated” products.
- DB behavior:
  - transaction rollback (multi-insert error → rollback),
  - foreign key constraints and deletion behavior (what can and cannot be deleted).

---

## Project structure

```text
src/
  server.js           # Minimal HTTP server + routing
  prismaClient.js     # Prisma client singleton
  index.js            # Optional entry / integration point
  services/
    productService.js     # CRUD for products + review-related helpers
    purchaseService.js    # createPurchase and transaction helpers
    analyticsService.js   # OLAP / reporting queries

prisma/
  schema.prisma       # Prisma models mapped onto the Postgres schema
  migrations/         # prisma migrate dev generated files

sql/
  initial_schema.sql  # Raw SQL schema (for lab / reference)

test/
  helpers/
    testDb.js         # resetDatabase + helper factories (createUserWithContact, etc.)
  services/
    productService.test.js
    purchaseService.test.js
    analyticsService.test.js
  db/
    transactionRollback.test.js
    cascadeDelete.test.js

Dockerfile
docker-compose.yml
package.json
.env                  # local dev env (not used inside container)
```

---

## Database schema overview

The database is normalized and corresponds to the lab / coursework requirements for an online auction:

- **Users** – marketplace users (buyers and sellers).
- **Contact data** – multiple emails/phones per user.
- **Billing info** – card metadata (last4, brand, token, billing address).
- **Categories** – catalog of product categories (with optional parent).
- **Products** – auction listings (single-quantity).
- **Transactions** – completed sales (final price + statuses).
- **Reviews** – product reviews from users.
- **User–Transaction roles** – link table capturing who was buyer/seller.

### Main relationships (ER-style)

- `user` 1 — * `contact_data`
- `user` 1 — * `billing_info`
- `user` 1 — * `product` (as seller)
- `category` 1 — * `product`
- `product` 1 — * `review`
- `product` 1 — 0..1 `transaction` (single-quantity sale)
- `transaction` 1 — * `user_transaction` (buyer + seller roles)

---

## Tables (short version)

### `user`

Stores marketplace users.

- `user_id` SERIAL PK
- `name` VARCHAR(64) NOT NULL
- `shipping_address` VARCHAR(255) NULL
- `created_at` TIMESTAMPTZ DEFAULT `now()`

### `contact_data`

Multiple contact entries per user.

- `contact_id` SERIAL PK
- `user_id` INT FK → `user(user_id)` **ON DELETE CASCADE**
- `email` VARCHAR(320) NOT NULL
- `phone_number` VARCHAR(32) NOT NULL
- `is_primary` BOOLEAN DEFAULT FALSE
- `created_at` TIMESTAMPTZ DEFAULT `now()`
- Unique: `(user_id, email)`

### `billing_info`

Billing profiles per user (only non-sensitive data).

- `billing_id` SERIAL PK
- `user_id` INT FK → `user(user_id)` ON DELETE CASCADE
- `card_last4` CHAR(4) NOT NULL
- `card_brand` VARCHAR(32) NULL
- `card_token` VARCHAR(255) NULL
- `billing_address` VARCHAR(255) NULL
- `is_default` BOOLEAN DEFAULT FALSE
- `created_at` TIMESTAMPTZ DEFAULT `now()`

### `category`

Product categories.

- `category_id` SERIAL PK
- `name` VARCHAR(100) UNIQUE NOT NULL
- `slug` VARCHAR(120) UNIQUE NULL
- `parent_id` INT FK → `category(category_id)` ON DELETE SET NULL
- `created_at` TIMESTAMPTZ DEFAULT `now()`

### `product`

Auction listings.

- `product_id` SERIAL PK
- `product_name` VARCHAR(128) NOT NULL
- `price` NUMERIC(10,2) CHECK `price >= 0` NOT NULL
- `seller_id` INT FK → `user(user_id)` ON DELETE CASCADE
- `category_id` INT FK → `category(category_id)` ON DELETE SET NULL
- `description` TEXT NULL
- `is_active` BOOLEAN DEFAULT TRUE
- `created_at` TIMESTAMPTZ DEFAULT `now()`

### `transaction`

Completed sales.

- `transaction_id` SERIAL PK
- `product_id` INT FK → `product(product_id)` ON DELETE RESTRICT
- `price_at_sale` NUMERIC(10,2) CHECK `price_at_sale >= 0` NOT NULL
- `transaction_date` TIMESTAMPTZ DEFAULT `now()`
- `payment_status` VARCHAR(50) NOT NULL
- `shipping_status` VARCHAR(50) NOT NULL

### `review`

Product reviews.

- `review_id` SERIAL PK
- `stars_amount` INT CHECK 1–5
- `review_title` VARCHAR(100) NULL
- `user_id` INT FK → `user(user_id)` ON DELETE CASCADE
- `product_id` INT FK → `product(product_id)` ON DELETE CASCADE
- `review_description` TEXT NULL
- `created_at` TIMESTAMPTZ DEFAULT `now()`
- Unique: `(user_id, product_id)` – one review per user per product

### `user_transaction`

Link table: who did what in each transaction.

- `user_transaction_id` SERIAL PK
- `user_id` INT FK → `user(user_id)` ON DELETE CASCADE
- `transaction_id` INT FK → `transaction(transaction_id)` ON DELETE CASCADE
- `role` ENUM `user_role` (`buyer`, `seller`)
- `created_at` TIMESTAMPTZ DEFAULT `now()`
- Unique: `(user_id, transaction_id, role)`
