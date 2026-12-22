-- Phase 1: Event.totalSeats (capacity) + Event.currency, RevokedToken (server-side logout).
-- Generated with `prisma migrate diff` from the previous schema, then the Event copy step was
-- hand-edited to backfill totalSeats (see below). Everything else is Prisma's own output.

-- CreateTable
CREATE TABLE "RevokedToken" (
    "tokenHash" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Event" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "dateTime" DATETIME NOT NULL,
    "ticketPrice" INTEGER NOT NULL,
    "seatsAvailable" INTEGER NOT NULL,
    "totalSeats" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
-- HAND-EDITED (Prisma generates this INSERT without "totalSeats", which fails on a non-empty table):
-- capacity = seats still available + seats held by CONFIRMED bookings, so for every existing event
--   totalSeats - seatsAvailable = SUM(tickets of CONFIRMED bookings)
-- "currency" is omitted on purpose: existing rows get the column default 'INR'.
INSERT INTO "new_Event" ("category", "code", "createdAt", "dateTime", "id", "name", "seatsAvailable", "ticketPrice", "updatedAt", "venue", "totalSeats")
SELECT "category", "code", "createdAt", "dateTime", "id", "name", "seatsAvailable", "ticketPrice", "updatedAt", "venue",
       "seatsAvailable" + COALESCE((SELECT SUM("b"."tickets") FROM "Booking" AS "b" WHERE "b"."eventId" = "Event"."id" AND "b"."status" = 'CONFIRMED'), 0)
FROM "Event";
DROP TABLE "Event";
ALTER TABLE "new_Event" RENAME TO "Event";
CREATE UNIQUE INDEX "Event_code_key" ON "Event"("code");
CREATE INDEX "Event_dateTime_idx" ON "Event"("dateTime");
CREATE INDEX "Event_category_idx" ON "Event"("category");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "RevokedToken_expiresAt_idx" ON "RevokedToken"("expiresAt");
