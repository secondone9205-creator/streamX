/*
  Warnings:

  - Added the required column `updatedAt` to the `Video` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'user';

-- AlterTable
ALTER TABLE "Video" ADD COLUMN     "duration" INTEGER,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;
