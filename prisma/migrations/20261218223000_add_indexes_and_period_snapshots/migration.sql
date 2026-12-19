-- AlterTable (100% aditivo y no destructivo: columnas nullable de snapshot financiero)
ALTER TABLE "Period"
ADD COLUMN "totalIncome" DECIMAL(14,2),
ADD COLUMN "totalAdvance" DECIMAL(14,2),
ADD COLUMN "totalLocalExpense" DECIMAL(14,2),
ADD COLUMN "totalPocketLoan" DECIMAL(14,2),
ADD COLUMN "workerShare" DECIMAL(14,2),
ADD COLUMN "ownerShare" DECIMAL(14,2),
ADD COLUMN "netPayment" DECIMAL(14,2),
ADD COLUMN "cashInBox" DECIMAL(14,2),
ADD COLUMN "ownerTakesFromCash" DECIMAL(14,2);

-- CreateIndex (índices compuestos para consultas históricas y analítica)
CREATE INDEX "Period_userId_status_idx" ON "Period"("userId", "status");

-- CreateIndex
CREATE INDEX "Period_userId_closedAt_idx" ON "Period"("userId", "closedAt");

-- CreateIndex
CREATE INDEX "CashMovement_periodId_effectiveDate_idx" ON "CashMovement"("periodId", "effectiveDate");

-- CreateIndex
CREATE INDEX "CashMovement_userId_effectiveDate_idx" ON "CashMovement"("userId", "effectiveDate");

-- CreateIndex (índice único parcial: garantiza como máximo un periodo OPEN por usuario)
CREATE UNIQUE INDEX "Period_userId_open_key" ON "Period" ("userId") WHERE status = 'OPEN';
