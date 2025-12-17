import { prisma } from "../prismaClient.js";

/**
 * Top buyers ranked by total spent.
 * Uses raw SQL because it’s easier with aggregates + joins.
 */
export async function getTopBuyers(limit = 10) {
  const rows = await prisma.$queryRaw`
    SELECT
      ut.user_id      AS "userId",
      u.name          AS "name",
      SUM(t.price_at_sale) AS "totalSpent",
      COUNT(DISTINCT t.transaction_id) AS "ordersCount"
    FROM user_transaction ut
    JOIN "transaction" t ON ut.transaction_id = t.transaction_id
    JOIN "user" u        ON ut.user_id        = u.user_id
    WHERE ut.role = 'buyer'
      AND t.payment_status = 'paid'
    GROUP BY ut.user_id, u.name
    ORDER BY "totalSpent" DESC
    LIMIT ${limit};
  `;

  return rows;
}

/**
 * Average revenue and rating per category.
 * This is a heavier OLAP-style query.
 */
export async function getCategoryStats() {
  const rows = await prisma.$queryRaw`
    WITH product_sales AS (
      SELECT
        p.category_id,
        p.product_id,
        SUM(t.price_at_sale) AS total_revenue
      FROM product p
      LEFT JOIN "transaction" t
        ON t.product_id = p.product_id
       AND t.payment_status = 'paid'
      GROUP BY p.category_id, p.product_id
    ),
    product_ratings AS (
      SELECT
        r.product_id,
        AVG(r.stars_amount) AS avg_rating,
        COUNT(*)            AS reviews_count
      FROM review r
      GROUP BY r.product_id
    )
    SELECT
      c.category_id AS "categoryId",
      c.name        AS "categoryName",
      AVG(ps.total_revenue)        AS "avgProductRevenue",
      AVG(pr.avg_rating)           AS "avgProductRating",
      SUM(ps.total_revenue)        AS "totalCategoryRevenue",
      AVG(pr.reviews_count)        AS "avgReviewsPerProduct"
    FROM category c
    LEFT JOIN product_sales  ps ON ps.category_id = c.category_id
    LEFT JOIN product_ratings pr ON pr.product_id = ps.product_id
    GROUP BY c.category_id, c.name
    HAVING AVG(ps.total_revenue) IS NOT NULL
    ORDER BY "totalCategoryRevenue" DESC;
  `;

  return rows;
}

/**
 * Products that never sold but have "good" reviews.
 */
export async function getUnsoldButHighlyRated({
  minRating = 4.0,
  minReviews = 3,
}) {
  const rows = await prisma.$queryRaw`
    SELECT
      p.product_id   AS "productId",
      p.product_name AS "productName",
      AVG(r.stars_amount) AS "avgRating",
      COUNT(r.review_id)  AS "reviewsCount"
    FROM product p
    JOIN review r ON r.product_id = p.product_id
    LEFT JOIN "transaction" t
           ON t.product_id = p.product_id
          AND t.payment_status = 'paid'
    WHERE t.transaction_id IS NULL
    GROUP BY p.product_id, p.product_name
    HAVING AVG(r.stars_amount) >= ${minRating}
       AND COUNT(r.review_id) >= ${minReviews}
    ORDER BY "avgRating" DESC, "reviewsCount" DESC;
  `;

  return rows;
}
