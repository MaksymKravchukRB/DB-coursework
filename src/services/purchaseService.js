import { prisma } from "../prismaClient.js";

/**
 * Creates a purchase transaction for given buyer and product.
 * - validates that product exists and is active
 * - uses product.price as price_at_sale
 * - inserts transaction
 * - links buyer + seller in user_transaction
 * - marks product inactive (single-quantity model)
 */
export async function createPurchase({ buyerId, productId }) {
  return prisma.$transaction(async (tx) => {
    // Load product with seller
    const product = await tx.product.findUnique({
      where: { productId },
      include: { seller: true },
    });

    if (!product) {
      throw new Error("Product not found");
    }

    if (!product.isActive) {
      throw new Error("Product is not available for purchase");
    }

    // Create transaction
    const transaction = await tx.transaction.create({
      data: {
        productId: product.productId,
        priceAtSale: product.price,
        paymentStatus: "paid", // in real app you’d set based on payment outcome
        shippingStatus: "pending", // initial state
      },
    });

    // Link buyer and seller in user_transaction
    await tx.userTransaction.createMany({
      data: [
        {
          userId: buyerId,
          transactionId: transaction.transactionId,
          role: "buyer",
        },
        {
          userId: product.sellerId,
          transactionId: transaction.transactionId,
          role: "seller",
        },
      ],
    });

    // Mark product inactive so it can't be sold again
    await tx.product.update({
      where: { productId: product.productId },
      data: { isActive: false },
    });

    return transaction;
  });
}

/**
 * Advances shipping status conditionally.
 * Only updates if current shippingStatus matches expectedCurrent.
 * This is a simple optimistic lock.
 */
export async function advanceShippingStatus({
  transactionId,
  expectedCurrent,
  newStatus,
}) {
  const updated = await prisma.transaction.updateMany({
    where: {
      transactionId,
      shippingStatus: expectedCurrent,
    },
    data: {
      shippingStatus: newStatus,
    },
  });

  if (updated.count === 0) {
    throw new Error(
      "Cannot update shipping status: transaction not found or invalid current state"
    );
  }

  return prisma.transaction.findUnique({
    where: { transactionId },
  });
}

/**
 * Fetch a transaction with buyer and seller info.
 */
export async function getTransactionDetails(transactionId) {
  const tx = await prisma.transaction.findUnique({
    where: { transactionId },
    include: {
      product: {
        include: {
          seller: {
            select: { userId: true, name: true },
          },
          category: {
            select: { categoryId: true, name: true },
          },
        },
      },
      userTx: {
        include: {
          user: {
            select: { userId: true, name: true },
          },
        },
      },
    },
  });

  if (!tx) {
    throw new Error("Transaction not found");
  }

  return tx;
}
