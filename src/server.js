import http from "http";
import { URL } from "url";
import { prisma } from "./prismaClient.js";

import {
  createPurchase,
  advanceShippingStatus,
  getTransactionDetails,
} from "./services/purchaseService.js";

import {
  createProduct,
  updateProduct,
  deactivateProduct,
  listActiveProducts,
  getProductDetails,
  getProductReviews,
  upsertReview,
  deleteReview,
} from "./services/productService.js";

import {
  getTopBuyers,
  getCategoryStats,
  getUnsoldButHighlyRated,
} from "./services/analyticsService.js";

/**
 * Helper: parse JSON request body
 */
function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk.toString("utf8");
      // basic protection, avoid someone sending gigabytes
      if (data.length > 1e6) {
        req.destroy();
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      if (!data) {
        resolve(null);
        return;
      }
      try {
        const json = JSON.parse(data);
        resolve(json);
      } catch (err) {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", (err) => reject(err));
  });
}

/**
 * Helper: send JSON response
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * Helper: 404
 */
function sendNotFound(res) {
  sendJson(res, 404, { error: "Not found" });
}

/**
 * Helper: method not allowed
 */
function sendMethodNotAllowed(res) {
  sendJson(res, 405, { error: "Method not allowed" });
}

/**
 * Very small router abstraction
 */
const routes = [];

// Registers a route: method + regexp + handler
function addRoute(method, pattern, handler) {
  routes.push({ method, pattern, handler });
}

/**
 * Match incoming request path with our patterns
 */
function matchRoute(method, pathname) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const match = pathname.match(route.pattern);
    if (match) {
      return { route, match };
    }
  }
  return null;
}

/* =========================
 * ROUTES DEFINITION
 * ========================= */

// Health check
addRoute("GET", /^\/health$/, async (req, res) => {
  sendJson(res, 200, { status: "ok" });
});

/**
 * PRODUCTS
 */

// GET /products?page=&pageSize=
addRoute("GET", /^\/products$/, async (req, res, _match, urlObj) => {
  const page = parseInt(urlObj.searchParams.get("page") || "0", 10);
  const pageSize = parseInt(urlObj.searchParams.get("pageSize") || "20", 10);

  const result = await listActiveProducts({ page, pageSize });
  sendJson(res, 200, result);
});

// GET /products/:id
addRoute("GET", /^\/products\/(\d+)$/, async (req, res, match) => {
  const productId = Number(match[1]);
  const product = await getProductDetails(productId);
  sendJson(res, 200, product);
});

// POST /products
// Body: { sellerId, productName, price, categoryId?, description? }
addRoute("POST", /^\/products$/, async (req, res) => {
  const body = await parseJsonBody(req);
  const { sellerId, productName, price, categoryId, description } = body || {};

  if (!sellerId || !productName || price == null) {
    sendJson(res, 400, {
      error: "sellerId, productName, and price are required",
    });
    return;
  }

  const product = await createProduct({
    sellerId,
    productName,
    price,
    categoryId,
    description,
  });

  sendJson(res, 201, product);
});

// PATCH /products/:id
// Body: { sellerId, productName?, price?, categoryId?, description?, isActive? }
addRoute("PATCH", /^\/products\/(\d+)$/, async (req, res, match) => {
  const productId = Number(match[1]);
  const body = await parseJsonBody(req);
  const { sellerId, ...data } = body || {};

  if (!sellerId) {
    sendJson(res, 400, { error: "sellerId is required" });
    return;
  }

  const updated = await updateProduct({ productId, sellerId, data });
  sendJson(res, 200, updated);
});

// POST /products/:id/deactivate
// Body: { sellerId? } (if you want to enforce ownership)
addRoute("POST", /^\/products\/(\d+)\/deactivate$/, async (req, res, match) => {
  const productId = Number(match[1]);
  const body = await parseJsonBody(req);
  const { sellerId = null } = body || {};

  const result = await deactivateProduct(productId, sellerId);
  sendJson(res, 200, result);
});

/**
 * REVIEWS
 */

// GET /products/:id/reviews
addRoute("GET", /^\/products\/(\d+)\/reviews$/, async (req, res, match) => {
  const productId = Number(match[1]);
  const reviews = await getProductReviews(productId);
  sendJson(res, 200, reviews);
});

// PUT /products/:id/reviews
// Body: { userId, starsAmount, reviewTitle?, reviewDescription? }
addRoute("PUT", /^\/products\/(\d+)\/reviews$/, async (req, res, match) => {
  const productId = Number(match[1]);
  const body = await parseJsonBody(req);
  const { userId, starsAmount, reviewTitle, reviewDescription } = body || {};

  if (!userId || starsAmount == null) {
    sendJson(res, 400, { error: "userId and starsAmount are required" });
    return;
  }

  const review = await upsertReview({
    userId,
    productId,
    starsAmount,
    reviewTitle,
    reviewDescription,
  });

  sendJson(res, 200, review);
});

// DELETE /reviews/:id
// Header or body must provide current user id (simplest: body.currentUserId)
addRoute("DELETE", /^\/reviews\/(\d+)$/, async (req, res, match) => {
  const reviewId = Number(match[1]);
  const body = await parseJsonBody(req);
  const currentUserId = body?.currentUserId;

  if (!currentUserId) {
    sendJson(res, 400, { error: "currentUserId is required" });
    return;
  }

  const result = await deleteReview(reviewId, currentUserId);
  if (result.count === 0) {
    sendJson(res, 404, { error: "Review not found or you are not the owner" });
  } else {
    sendJson(res, 200, { deleted: result.count });
  }
});

/**
 * PURCHASE / TRANSACTIONS
 */

// POST /purchases
// Body: { buyerId, productId }
addRoute("POST", /^\/purchases$/, async (req, res) => {
  const body = await parseJsonBody(req);
  const { buyerId, productId } = body || {};

  if (!buyerId || !productId) {
    sendJson(res, 400, { error: "buyerId and productId are required" });
    return;
  }

  const tx = await createPurchase({ buyerId, productId });
  sendJson(res, 201, tx);
});

// GET /transactions/:id
addRoute("GET", /^\/transactions\/(\d+)$/, async (req, res, match) => {
  const transactionId = Number(match[1]);
  const tx = await getTransactionDetails(transactionId);
  sendJson(res, 200, tx);
});

// POST /transactions/:id/shipping
// Body: { expectedCurrent, newStatus }
addRoute(
  "POST",
  /^\/transactions\/(\d+)\/shipping$/,
  async (req, res, match) => {
    const transactionId = Number(match[1]);
    const body = await parseJsonBody(req);
    const { expectedCurrent, newStatus } = body || {};

    if (!expectedCurrent || !newStatus) {
      sendJson(res, 400, {
        error: "expectedCurrent and newStatus are required",
      });
      return;
    }

    const updated = await advanceShippingStatus({
      transactionId,
      expectedCurrent,
      newStatus,
    });

    sendJson(res, 200, updated);
  }
);

/**
 * ANALYTICS
 */

// GET /analytics/top-buyers?limit=
addRoute(
  "GET",
  /^\/analytics\/top-buyers$/,
  async (req, res, _match, urlObj) => {
    const limit = parseInt(urlObj.searchParams.get("limit") || "10", 10);
    const rows = await getTopBuyers(limit);
    sendJson(res, 200, rows);
  }
);

// GET /analytics/category-stats
addRoute("GET", /^\/analytics\/category-stats$/, async (req, res) => {
  const rows = await getCategoryStats();
  sendJson(res, 200, rows);
});

// GET /analytics/unsold-highly-rated?minRating=&minReviews=
addRoute(
  "GET",
  /^\/analytics\/unsold-highly-rated$/,
  async (req, res, _match, urlObj) => {
    const minRating = parseFloat(urlObj.searchParams.get("minRating") || "4.0");
    const minReviews = parseInt(
      urlObj.searchParams.get("minReviews") || "3",
      10
    );

    const rows = await getUnsoldButHighlyRated({ minRating, minReviews });
    sendJson(res, 200, rows);
  }
);

/* =========================
 * SERVER
 * ========================= */

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host}`);
    const { pathname } = urlObj;
    const method = req.method || "GET";

    const match = matchRoute(method, pathname);
    if (!match) {
      sendNotFound(res);
      return;
    }

    const { route, match: reMatch } = match;

    // Handler signature: (req, res, match, urlObj)
    await route.handler(req, res, reMatch, urlObj);
  } catch (err) {
    console.error("Request error:", err);
    sendJson(res, 500, { error: "Internal server error" });
  }
});

// Graceful shutdown
function shutdown() {
  console.log("Shutting down HTTP server...");
  server.close(() => {
    prisma
      .$disconnect()
      .then(() => {
        console.log("Prisma disconnected. Bye.");
        process.exit(0);
      })
      .catch((err) => {
        console.error("Error disconnecting prisma", err);
        process.exit(1);
      });
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`HTTP server listening on http://localhost:${PORT}`);
});
