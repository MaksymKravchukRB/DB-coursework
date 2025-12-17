// test/services/analyticsService.test.js
import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../src/prismaClient.js";
import {
  resetDatabase,
  createUserWithContact,
  createCategory,
  createProductForSeller,
  createReview,
} from "../helpers/testDb.js";

import {
  getTopBuyers,
  getCategoryStats,
  getUnsoldButHighlyRated,
} from "../../src/services/analyticsService.js";
import { createPurchase } from "../../src/services/purchaseService.js";

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await prisma.$disconnect();
});

test("getTopBuyers returns empty array when there are no transactions", async () => {
  const rows = await getTopBuyers(10);
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, 0);
});

test("getTopBuyers returns buyers ordered by totalSpent", async () => {
  const seller = await createUserWithContact("Seller");
  const buyer1 = await createUserWithContact("Buyer1");
  const buyer2 = await createUserWithContact("Buyer2");
  const category = await createCategory("Electronics");

  const p1 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 100,
  });
  const p2 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 200,
  });

  await createPurchase({ buyerId: buyer1.userId, productId: p1.productId }); // 100
  await createPurchase({ buyerId: buyer2.userId, productId: p2.productId }); // 200

  const rows = await getTopBuyers(10);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].userId, buyer2.userId);
  assert.equal(Number(rows[0].totalSpent), 200);
  assert.equal(rows[1].userId, buyer1.userId);
  assert.equal(Number(rows[1].totalSpent), 100);
});

test("getCategoryStats returns aggregated stats per category", async () => {
  const seller = await createUserWithContact("Seller");
  const cat1 = await createCategory("Books");
  const cat2 = await createCategory("Games");

  const p1 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: cat1.categoryId,
    price: 10,
  });
  const p2 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: cat1.categoryId,
    price: 20,
  });
  const p3 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: cat2.categoryId,
    price: 30,
  });

  const buyer = await createUserWithContact("Buyer");

  await createPurchase({ buyerId: buyer.userId, productId: p1.productId }); // cat1: 10
  await createPurchase({ buyerId: buyer.userId, productId: p3.productId }); // cat2: 30

  const stats = await getCategoryStats();

  assert.ok(Array.isArray(stats));
  const books = stats.find((c) => c.categoryName === "Books");
  const games = stats.find((c) => c.categoryName === "Games");

  assert.ok(books);
  assert.ok(games);
  assert.ok(Number(books.totalCategoryRevenue) >= 10);
  assert.ok(Number(games.totalCategoryRevenue) >= 30);
});

test("getUnsoldButHighlyRated returns products with reviews but no sales", async () => {
  const seller = await createUserWithContact("Seller");

  // three different buyers for the unsold product
  const buyer1 = await createUserWithContact("Buyer1");
  const buyer2 = await createUserWithContact("Buyer2");
  const buyer3 = await createUserWithContact("Buyer3");

  const category = await createCategory("Toys");

  const unsold = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 50,
  });

  const sold = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 60,
  });

  // unsold but well rated: 3 reviews from 3 different users
  await createReview({
    userId: buyer1.userId,
    productId: unsold.productId,
    starsAmount: 5,
  });
  await createReview({
    userId: buyer2.userId,
    productId: unsold.productId,
    starsAmount: 4,
  });
  await createReview({
    userId: buyer3.userId,
    productId: unsold.productId,
    starsAmount: 5,
  });

  // sold product with some rating + one sale
  await createReview({
    userId: buyer1.userId,
    productId: sold.productId,
    starsAmount: 5,
  });
  await createPurchase({
    buyerId: buyer1.userId,
    productId: sold.productId,
  });

  const rows = await getUnsoldButHighlyRated({
    minRating: 4.0,
    minReviews: 3,
  });

  // we expect unsold product to be present
  assert.ok(rows.length >= 1);
  const found = rows.find((r) => r.productId === unsold.productId);
  assert.ok(found, "unsold but highly rated product should be present");
  assert.equal(found.productName, unsold.productName);
});
