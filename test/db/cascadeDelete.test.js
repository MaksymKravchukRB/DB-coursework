import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../src/prismaClient.js";
import {
  resetDatabase,
  createUserWithContact,
  createCategory,
  createProductForSeller,
} from "../helpers/testDb.js";
import { createPurchase } from "../../src/services/purchaseService.js";

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await prisma.$disconnect();
});

/**
 * Test 1:
 * Deleting a user with only contact_data should cascade delete contacts.
 */
test("deleting simple user cascades to contacts", async () => {
  const user = await createUserWithContact("Simple User");

  const beforeContacts = await prisma.contactData.count({
    where: { userId: user.userId },
  });
  assert.ok(beforeContacts > 0, "user should have at least one contact");

  // Delete user – FK is ON DELETE CASCADE for contact_data.user_id
  await prisma.user.delete({
    where: { userId: user.userId },
  });

  const afterUser = await prisma.user.findUnique({
    where: { userId: user.userId },
  });
  const afterContacts = await prisma.contactData.count({
    where: { userId: user.userId },
  });

  assert.equal(afterUser, null, "user should be deleted");
  assert.equal(
    afterContacts,
    0,
    "contacts should be deleted via ON DELETE CASCADE"
  );
});

/**
 * Test 2:
 * Seller with sold products cannot be deleted because transactions reference products.
 * This shows RESTRICT-like behavior on the sales side.
 */
test("deleting seller with sold products fails due to FK on transactions", async () => {
  const seller = await createUserWithContact("Seller");
  const buyer = await createUserWithContact("Buyer");
  const category = await createCategory("Electronics");

  const product = await createProductForSeller({
    sellerId: seller.userId,
    categoryId: category.categoryId,
    price: 100,
  });

  // create a real sale
  await createPurchase({
    buyerId: buyer.userId,
    productId: product.productId,
  });

  // Try to delete seller – should fail due to transactions referencing product
  await assert.rejects(
    () =>
      prisma.user.delete({
        where: { userId: seller.userId },
      }),
    /foreign key|constraint/i
  );

  // Data should still be there after failed delete
  const stillSeller = await prisma.user.findUnique({
    where: { userId: seller.userId },
  });
  const stillProduct = await prisma.product.findUnique({
    where: { productId: product.productId },
  });
  const txCount = await prisma.transaction.count({
    where: { productId: product.productId },
  });

  assert.ok(stillSeller, "seller should still exist after failed delete");
  assert.ok(stillProduct, "product should still exist after failed delete");
  assert.ok(txCount > 0, "transactions should still exist");
});
