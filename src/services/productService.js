import { prisma } from "../prismaClient.js";

/**
 * Create a new product listing for a seller.
 */
export async function createProduct({
  sellerId,
  productName,
  price,
  categoryId = null,
  description = null,
}) {
  // basic validation
  if (!productName || typeof productName !== "string") {
    throw new Error("productName is required");
  }

  if (price == null || Number(price) < 0) {
    throw new Error("price must be non-negative");
  }

  return prisma.product.create({
    data: {
      sellerId,
      productName,
      price,
      categoryId,
      description,
      isActive: true,
    },
  });
}

/**
 * Update an existing product.
 * Only the owner (sellerId) is allowed to update.
 */
export async function updateProduct({ productId, sellerId, data }) {
  const product = await prisma.product.findUnique({
    where: { productId },
    select: { productId: true, sellerId: true },
  });

  if (!product) {
    throw new Error("Product not found");
  }

  if (product.sellerId !== sellerId) {
    throw new Error("You are not allowed to update this product");
  }

  // Whitelist updateable fields
  const allowedFields = [
    "productName",
    "price",
    "categoryId",
    "description",
    "isActive",
  ];
  const updateData = {};

  for (const key of allowedFields) {
    if (key in data) {
      updateData[key] = data[key];
    }
  }

  if (Object.keys(updateData).length === 0) {
    throw new Error("No valid fields to update");
  }

  return prisma.product.update({
    where: { productId },
    data: updateData,
  });
}

/**
 * Soft-delete / deactivate product.
 * Optionally checks seller ownership.
 */
export async function deactivateProduct(productId, sellerId = null) {
  if (sellerId != null) {
    const product = await prisma.product.findUnique({
      where: { productId },
      select: { productId: true, sellerId: true },
    });

    if (!product) {
      throw new Error("Product not found");
    }

    if (product.sellerId !== sellerId) {
      throw new Error("You are not allowed to deactivate this product");
    }
  }

  return prisma.product.update({
    where: { productId },
    data: { isActive: false },
  });
}

/**
 * Delete a review if it belongs to the current user.
 * Returns { count } describing how many rows were deleted.
 */
export async function deleteReview(reviewId, currentUserId) {
  return prisma.review.deleteMany({
    where: {
      reviewId,
      userId: currentUserId,
    },
  });
}

/**
 * List active products with seller + category information.
 * Supports simple pagination.
 */
export async function listActiveProducts({ page = 0, pageSize = 20 }) {
  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true },
      include: {
        seller: {
          select: { userId: true, name: true },
        },
        category: {
          select: { categoryId: true, name: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: page * pageSize,
      take: pageSize,
    }),
    prisma.product.count({
      where: { isActive: true },
    }),
  ]);

  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  };
}

/**
 * Get single product details, including seller, category and aggregate review info.
 */
export async function getProductDetails(productId) {
  const product = await prisma.product.findUnique({
    where: { productId },
    include: {
      seller: {
        select: { userId: true, name: true },
      },
      category: {
        select: { categoryId: true, name: true },
      },
      reviews: {
        select: {
          reviewId: true,
          starsAmount: true,
          reviewTitle: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      },
    },
  });

  if (!product) {
    throw new Error("Product not found");
  }

  // simple computed fields, could be moved to an analytics query
  const ratingSum = product.reviews.reduce(
    (acc, r) => acc + (r.starsAmount ?? 0),
    0
  );
  const ratingCount = product.reviews.filter(
    (r) => r.starsAmount != null
  ).length;
  const avgRating = ratingCount > 0 ? ratingSum / ratingCount : null;

  return {
    ...product,
    avgRating,
    ratingCount,
  };
}

/**
 * Get all reviews for a product with reviewer info.
 */
export async function getProductReviews(productId) {
  return prisma.review.findMany({
    where: { productId },
    include: {
      user: {
        select: { userId: true, name: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

/**
 * Create or update a review from a user for a product (upsert).
 * Enforces one_review_per_user_product logically.
 */
export async function upsertReview({
  userId,
  productId,
  starsAmount,
  reviewTitle,
  reviewDescription,
}) {
  if (starsAmount < 1 || starsAmount > 5) {
    throw new Error("starsAmount must be between 1 and 5");
  }

  return prisma.review.upsert({
    where: {
      // Must match the unique constraint name in schema.prisma
      userId_productId: {
        userId,
        productId,
      },
    },
    update: {
      starsAmount,
      reviewTitle,
      reviewDescription,
    },
    create: {
      userId,
      productId,
      starsAmount,
      reviewTitle,
      reviewDescription,
    },
  });
}
