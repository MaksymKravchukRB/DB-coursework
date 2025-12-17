import { prisma } from "../../src/prismaClient.js";

let userCounter = 1;
let categoryCounter = 1;
let productCounter = 1;

/**
 * Truncate all tables and reset identity counters.
 * ONLY for tests – DO NOT use in production.
 */
export async function resetDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      user_transaction,
      review,
      "transaction",
      product,
      billing_info,
      contact_data,
      category,
      "user"
    RESTART IDENTITY CASCADE;
  `);

  userCounter = 1;
  categoryCounter = 1;
  productCounter = 1;
}

/**
 * Create a user with a primary contact record.
 */
export async function createUserWithContact(name = null) {
  const n = name ?? `Test User ${userCounter}`;
  const user = await prisma.user.create({
    data: {
      name: n,
      shippingAddress: "Test Street 1",
    },
  });

  await prisma.contactData.create({
    data: {
      userId: user.userId,
      email: `user${userCounter}@example.com`,
      phoneNumber: `+1234567${userCounter}`,
      isPrimary: true,
    },
  });

  userCounter += 1;
  return user;
}

/**
 * Create a test category.
 */
export async function createCategory(name = null) {
  const n = name ?? `Category ${categoryCounter}`;
  const category = await prisma.category.create({
    data: {
      name: n,
      slug: `cat-${categoryCounter}`,
    },
  });
  categoryCounter += 1;
  return category;
}

/**
 * Create a product owned by a seller.
 */
export async function createProductForSeller({
  sellerId,
  categoryId = null,
  price = 100.0,
  productName = null,
  description = "Test product",
}) {
  const name = productName ?? `Product ${productCounter}`;
  const product = await prisma.product.create({
    data: {
      sellerId,
      categoryId,
      productName: name,
      price,
      description,
      isActive: true,
    },
  });
  productCounter += 1;
  return product;
}

/**
 * Helper to create a review.
 */
export async function createReview({
  userId,
  productId,
  starsAmount = 5,
  reviewTitle = "Good",
  reviewDescription = "Great product",
}) {
  return prisma.review.create({
    data: {
      userId,
      productId,
      starsAmount,
      reviewTitle,
      reviewDescription,
    },
  });
}
