-- =============================================================================
-- 02_backfill_closed_period_snapshots.sql (IDEMPOTENTE Y NO DESTRUCTIVO)
-- Ejecutar DESPUÉS de aplicar la migración 20261218223000_add_indexes_and_period_snapshots.
--
-- Objetivo:
--   Poblar las 9 columnas de snapshot financiero en los periodos CLOSED existentes
--   calculándolas desde "CashMovement" con la misma fórmula 50/50 de PeriodsService.
--
-- Garantías de seguridad:
--   - NO modifica ni borra ninguna fila de "CashMovement".
--   - Solo actualiza filas de "Period" con status = 'CLOSED' que tengan al menos
--     una columna de snapshot en NULL (idempotente).
--   - Maneja periodos cerrados sin movimientos usando COALESCE(..., 0).
-- =============================================================================

BEGIN;

WITH aggregated AS (
  SELECT
    p."id" AS period_id,
    COALESCE(SUM(CASE WHEN cm."type" = 'INCOME' THEN cm."amount" ELSE 0 END), 0)::DECIMAL(14,2) AS total_income,
    COALESCE(SUM(CASE WHEN cm."type" = 'ADVANCE' THEN cm."amount" ELSE 0 END), 0)::DECIMAL(14,2) AS total_advance,
    COALESCE(SUM(CASE WHEN cm."type" = 'LOCAL_EXPENSE' THEN cm."amount" ELSE 0 END), 0)::DECIMAL(14,2) AS total_local_expense,
    COALESCE(SUM(CASE WHEN cm."type" = 'POCKET_LOAN' THEN cm."amount" ELSE 0 END), 0)::DECIMAL(14,2) AS total_pocket_loan
  FROM "Period" p
  LEFT JOIN "CashMovement" cm
    ON cm."periodId" = p."id"
   AND cm."deletedAt" IS NULL
  WHERE p."status" = 'CLOSED'
    AND (
      p."totalIncome" IS NULL
      OR p."totalAdvance" IS NULL
      OR p."totalLocalExpense" IS NULL
      OR p."totalPocketLoan" IS NULL
      OR p."workerShare" IS NULL
      OR p."ownerShare" IS NULL
      OR p."netPayment" IS NULL
      OR p."cashInBox" IS NULL
      OR p."ownerTakesFromCash" IS NULL
    )
  GROUP BY p."id"
),
shares AS (
  SELECT
    period_id,
    total_income,
    total_advance,
    total_local_expense,
    total_pocket_loan,
    ROUND(total_income / 2.0, 2)::DECIMAL(14,2) AS worker_share
  FROM aggregated
),
computed AS (
  SELECT
    period_id,
    total_income,
    total_advance,
    total_local_expense,
    total_pocket_loan,
    worker_share,
    (total_income - worker_share)::DECIMAL(14,2) AS owner_share,
    (worker_share - total_advance + total_pocket_loan)::DECIMAL(14,2) AS net_payment,
    (total_income - total_advance - total_local_expense)::DECIMAL(14,2) AS cash_in_box
  FROM shares
)
UPDATE "Period" p
SET
  "totalIncome" = c.total_income,
  "totalAdvance" = c.total_advance,
  "totalLocalExpense" = c.total_local_expense,
  "totalPocketLoan" = c.total_pocket_loan,
  "workerShare" = c.worker_share,
  "ownerShare" = c.owner_share,
  "netPayment" = c.net_payment,
  "cashInBox" = c.cash_in_box,
  "ownerTakesFromCash" = (c.cash_in_box - c.net_payment)::DECIMAL(14,2)
FROM computed c
WHERE p."id" = c.period_id;

COMMIT;
