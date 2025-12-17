import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../src/prismaClient.js";
import {
  resetDatabase,
  createUserWithContact,
  createCategory,
  createProductForSeller,
} from "../helpers/testDb.js";

import {
  createPurchase,
  advanceShippingStatus,
  getTransactionDetails,
} from "../../src/services/purchaseService.js";

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await prisma.$disconnect();
});

test("createPurchase creates tx, links buyer/seller, deactivates product", async () => {
  const seller = await createUserWithContact("Seller");
  const buyer = await createUserWithContact("Buyer");
  const category = await createCategory("Electronics");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 123.45,
  });

  const tx = await createPurchase({
    buyerId: buyer.userId,
    productId: product.productId,
  });

  assert.ok(tx.transactionId, "transactionId should be set");
  assert.equal(tx.productId, product.productId);
  assert.equal(Number(tx.priceAtSale), Number(product.price));
  assert.equal(tx.paymentStatus, "paid");
  assert.equal(tx.shippingStatus, "pending");

  const reloadedProduct = await prisma.product.findUnique({
    where: { productId: product.productId },
  });
  assert.equal(
    reloadedProduct.isActive,
    false,
    "product should be deactivated"
  );

  const links = await prisma.userTransaction.findMany({
    where: { transactionId: tx.transactionId },
    orderBy: { role: "asc" },
  });

  assert.equal(links.length, 2);
  const roles = links.map((l) => l.role).sort();
  assert.deepEqual(roles, ["buyer", "seller"]);

  const buyerLink = links.find((l) => l.role === "buyer");
  const sellerLink = links.find((l) => l.role === "seller");

  assert.equal(buyerLink.userId, buyer.userId);
  assert.equal(sellerLink.userId, seller.userId);
});

test("createPurchase fails if product is inactive", async () => {
  const seller = await createUserWithContact("Seller");
  const buyer = await createUserWithContact("Buyer");
  const category = await createCategory("Electronics");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 50,
  });

  // Manually deactivate product
  await prisma.product.update({
    where: { productId: product.productId },
    data: { isActive: false },
  });

  await assert.rejects(
    () =>
      createPurchase({
        buyerId: buyer.userId,
        productId: product.productId,
      }),
    /not available/i
  );
});

test("advanceShippingStatus moves status only from expectedCurrent", async () => {
  const seller = await createUserWithContact("Seller");
  const buyer = await createUserWithContact("Buyer");
  const category = await createCategory();

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 10,
  });

  const tx = await createPurchase({
    buyerId: buyer.userId,
    productId: product.productId,
  });

  // success: pending -> shipped
  const updated = await advanceShippingStatus({
    transactionId: tx.transactionId,
    expectedCurrent: "pending",
    newStatus: "shipped",
  });

  assert.equal(updated.shippingStatus, "shipped");

  // fail: try to move from pending again (now it's shipped)
  await assert.rejects(
    () =>
      advanceShippingStatus({
        transactionId: tx.transactionId,
        expectedCurrent: "pending",
        newStatus: "delivered",
      }),
    /Cannot update shipping status/
  );
});

test("getTransactionDetails returns product, users, category", async () => {
  const seller = await createUserWithContact("Seller");
  const buyer = await createUserWithContact("Buyer");
  const category = await createCategory("Books");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 20,
  });

  const tx = await createPurchase({
    buyerId: buyer.userId,
    productId: product.productId,
  });

  const full = await getTransactionDetails(tx.transactionId);

  assert.ok(full.product, "should include product");
  assert.equal(full.product.productId, product.productId);
  assert.equal(full.product.category.categoryId, category.categoryId);

  // userTx should have two entries with user info
  assert.ok(Array.isArray(full.userTx));
  assert.equal(full.userTx.length, 2);
  const buyerEntry = full.userTx.find((ut) => ut.role === "buyer");
  const sellerEntry = full.userTx.find((ut) => ut.role === "seller");
  assert.equal(buyerEntry.user.userId, buyer.userId);
  assert.equal(sellerEntry.user.userId, seller.userId);
});
