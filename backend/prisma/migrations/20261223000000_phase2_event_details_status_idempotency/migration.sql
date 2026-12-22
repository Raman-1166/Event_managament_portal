-- Phase 2: Event.description / imageUrl / status (DRAFT | PUBLISHED | COMPLETED) and IdempotencyKey
-- (safe retries of POST /api/events/{id}/book). Generated with `prisma migrate diff` from the Phase 1
-- schema; NOT hand-edited. Existing events get status 'PUBLISHED' from the column default, so they stay
-- visible and bookable exactly as before.

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,

    PRIMARY KEY ("userId", "key"),
    CONSTRAINT "IdempotencyKey_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking" ("id") ON DELETE CASCADE ON UPDATE CASCADE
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
    "description" TEXT,
    "imageUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Event" ("category", "code", "createdAt", "currency", "dateTime", "id", "name", "seatsAvailable", "ticketPrice", "totalSeats", "updatedAt", "venue") SELECT "category", "code", "createdAt", "currency", "dateTime", "id", "name", "seatsAvailable", "ticketPrice", "totalSeats", "updatedAt", "venue" FROM "Event";
DROP TABLE "Event";
ALTER TABLE "new_Event" RENAME TO "Event";
CREATE UNIQUE INDEX "Event_code_key" ON "Event"("code");
CREATE INDEX "Event_dateTime_idx" ON "Event"("dateTime");
CREATE INDEX "Event_category_idx" ON "Event"("category");
CREATE INDEX "Event_status_dateTime_idx" ON "Event"("status", "dateTime");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "IdempotencyKey_bookingId_idx" ON "IdempotencyKey"("bookingId");

-- CreateIndex
CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");
