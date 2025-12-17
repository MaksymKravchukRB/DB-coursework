import test, { beforeEach, after } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../src/prismaClient.js";
import { resetDatabase } from "../helpers/testDb.js";

beforeEach(async () => {
  await resetDatabase();
});

after(async () => {
  await prisma.$disconnect();
});

test("successful transaction commits all inserts", async () => {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: "Tx User",
        shippingAddress: "Tx Street",
      },
    });

    await tx.contactData.create({
      data: {
        userId: user.userId,
        email: "txuser@example.com",
        phoneNumber: "+1111111",
        isPrimary: true,
      },
    });
  });

  const user = await prisma.user.findFirst({
    where: { name: "Tx User" },
    include: { contacts: true },
  });

  assert.ok(user, "user should exist after successful transaction");
  assert.equal(user.contacts.length, 1);
  assert.equal(user.contacts[0].email, "txuser@example.com");
});

test("failed transaction rolls back all inserts", async () => {
  await assert.rejects(async () => {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: "Rollback User",
          shippingAddress: "Rollback Street",
        },
      });

      // first insert with this email
      await tx.contactData.create({
        data: {
          userId: user.userId,
          email: "dupe@example.com",
          phoneNumber: "+2222222",
          isPrimary: true,
        },
      });

      // second insert with same (userId, email) -> violates contact_unique_user_email
      await tx.contactData.create({
        data: {
          userId: user.userId,
          email: "dupe@example.com",
          phoneNumber: "+3333333",
          isPrimary: false,
        },
      });
    });
  }, /Unique constraint/i);

  // After rollback, neither user nor contacts should be present
  const users = await prisma.user.findMany({
    where: { name: "Rollback User" },
  });
  const contacts = await prisma.contactData.findMany({
    where: { email: "dupe@example.com" },
  });

  assert.equal(users.length, 0, "user should not exist after rollback");
  assert.equal(contacts.length, 0, "contacts should not exist after rollback");
});
