-- AlterTable (100% aditivo y no destructivo: soft delete auditable en CashMovement)
ALTER TABLE "CashMovement" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- CreateIndex (optimiza consultas filtradas por periodId y deletedAt)
CREATE INDEX "CashMovement_periodId_deletedAt_idx" ON "CashMovement"("periodId", "deletedAt");
