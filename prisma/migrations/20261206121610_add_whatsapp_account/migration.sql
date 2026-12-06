-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
-- CREATE TABLE "WhatsappAccount" (
--     "id" TEXT NOT NULL,
--     "wabaId" TEXT NOT NULL,
--     "userAccessToken" TEXT NOT NULL,
--     "tokenIv" TEXT NOT NULL,
--     "tokenAuthTag" TEXT NOT NULL,
--     "phoneNumbers" JSONB,
--     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
--     "updatedAt" TIMESTAMP(3) NOT NULL,
--     CONSTRAINT "WhatsappAccount_pkey" PRIMARY KEY ("id")
-- );

-- CreateTable
CREATE TABLE "WhatsappAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "wabaId" TEXT,
    "phoneNumberId" TEXT,
    "phoneNumber" TEXT,
    "businessId" TEXT,
    "userAccessToken" TEXT,
    "tokenIv" TEXT,
    "tokenAuthTag" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsappAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappAccount_wabaId_key" ON "WhatsappAccount" ("wabaId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappAccount_phoneNumberId_key" ON "WhatsappAccount" ("phoneNumberId");