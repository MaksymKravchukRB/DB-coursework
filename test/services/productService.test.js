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
  createProduct,
  updateProduct,
  deactivateProduct,
  listActiveProducts,
  getProductDetails,
  getProductReviews,
  upsertReview,
  deleteReview,
} from "../../src/services/productService.js";

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await prisma.$disconnect();
});

test("createProduct creates active product for seller", async () => {
  const seller = await createUserWithContact("Seller");
  const category = await createCategory("Phones");

  const product = await createProduct({
    sellerId: seller.userId,
    productName: "iPhone 99",
    price: 999.99,
    categoryId: category.categoryId,
    description: "Very new phone",
  });

  assert.ok(product.productId);
  assert.equal(product.sellerId, seller.userId);
  assert.equal(product.categoryId, category.categoryId);
  assert.equal(product.isActive, true);
});

test("updateProduct only works for owner and updates allowed fields", async () => {
  const seller = await createUserWithContact("Seller");
  const otherUser = await createUserWithContact("Other");
  const category = await createCategory("Laptops");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 1000,
    productName: "Laptop X",
  });

  // Fails for non-owner
  await assert.rejects(
    () =>
      updateProduct({
        productId: product.productId,
        sellerId: otherUser.userId,
        data: { price: 1100 },
      }),
    /not allowed/i
  );

  // Succeeds for owner
  const updated = await updateProduct({
    productId: product.productId,
    sellerId: seller.userId,
    data: {
      price: 1100,
      description: "Updated description",
    },
  });

  assert.equal(Number(updated.price), 1100);
  assert.equal(updated.description, "Updated description");
});

test("deactivateProduct sets isActive=false and can enforce ownership", async () => {
  const seller = await createUserWithContact("Seller");
  const otherUser = await createUserWithContact("Other");
  const category = await createCategory("Games");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 50,
  });

  // Enforce ownership: other user cannot deactivate
  await assert.rejects(
    () => deactivateProduct(product.productId, otherUser.userId),
    /not allowed/i
  );

  // Owner can deactivate
  const deactivated = await deactivateProduct(product.productId, seller.userId);
  assert.equal(deactivated.isActive, false);
});

test("listActiveProducts returns paginated results with seller and category", async () => {
  const seller = await createUserWithContact("Seller");
  const category = await createCategory("Misc");

  // create 3 products, deactivate one
  const p1 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 10,
  });
  const p2 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 20,
  });
  const p3 = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 30,
  });

  await deactivateProduct(p2.productId);

  const result = await listActiveProducts({ page: 0, pageSize: 10 });

  assert.equal(result.page, 0);
  assert.equal(result.pageSize, 10);
  assert.equal(result.total, 2);
  assert.equal(result.items.length, 2);

  for (const item of result.items) {
    assert.equal(item.seller.userId, seller.userId);
    assert.equal(item.category.categoryId, category.categoryId);
    assert.equal(item.isActive, true);
  }
});

test("upsertReview creates and then updates review for same user/product", async () => {
  const user = await createUserWithContact("Buyer");
  const seller = await createUserWithContact("Seller");
  const category = await createCategory("Books");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 15,
  });

  const review1 = await upsertReview({
    userId: user.userId,
    productId: product.productId,
    starsAmount: 5,
    reviewTitle: "Great",
    reviewDescription: "Loved it",
  });

  assert.equal(review1.starsAmount, 5);

  const review2 = await upsertReview({
    userId: user.userId,
    productId: product.productId,
    starsAmount: 3,
    reviewTitle: "Ok",
    reviewDescription: "Changed mind",
  });

  assert.equal(review2.reviewId, review1.reviewId);
  assert.equal(review2.starsAmount, 3);
});

test("getProductDetails returns avgRating and ratingCount", async () => {
  const user1 = await createUserWithContact("User1");
  const user2 = await createUserWithContact("User2");
  const seller = await createUserWithContact("Seller");
  const category = await createCategory("Toys");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 25,
  });

  await createReview({
    userId: user1.userId,
    productId: product.productId,
    starsAmount: 5,
  });
  await createReview({
    userId: user2.userId,
    productId: product.productId,
    starsAmount: 3,
  });

  const details = await getProductDetails(product.productId);

  assert.equal(details.productId, product.productId);
  assert.equal(details.ratingCount, 2);
  assert.ok(details.avgRating >= 4.0 && details.avgRating <= 5.0);
  assert.ok(Array.isArray(details.reviews));
});

test("deleteReview only deletes if owned by current user", async () => {
  const user1 = await createUserWithContact("User1");
  const user2 = await createUserWithContact("User2");
  const seller = await createUserWithContact("Seller");
  const category = await createCategory("Shoes");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 40,
  });

  const r1 = await createReview({
    userId: user1.userId,
    productId: product.productId,
  });

  // user2 can't delete review1
  const res1 = await deleteReview(r1.reviewId, user2.userId);
  assert.equal(res1.count, 0);

  // user1 can delete own review
  const res2 = await deleteReview(r1.reviewId, user1.userId);
  assert.equal(res2.count, 1);

  const remaining = await getProductReviews(product.productId);
  assert.equal(remaining.length, 0);
});
