import { prisma } from "./prismaClient.js";
import { createPurchase, getTopBuyers } from "./services/purchaseService.js";

async function main() {
  // quick smoke test: count users, print top buyers
  const usersCount = await prisma.user.count();
  console.log("Users in DB:", usersCount);

  const topBuyers = await getTopBuyers(5);
  console.log("Top buyers:", topBuyers);
}

main()
  .catch((e) => {
    console.error(e);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
