-- =============================================================================
-- 01_check_duplicate_open_periods.sql (SOLO LECTURA)
-- Ejecutar ANTES de aplicar la migración 20261218223000_add_indexes_and_period_snapshots
-- para verificar que ningún usuario tenga más de un periodo en estado OPEN.
-- Si esta consulta devuelve 0 filas, es seguro crear el índice único parcial
-- "Period_userId_open_key".
-- =============================================================================

SELECT
  p."userId",
  u."email",
  COUNT(*) AS open_periods_count,
  ARRAY_AGG(p."id" ORDER BY p."createdAt" ASC) AS open_period_ids,
  MIN(p."createdAt") AS oldest_open_at,
  MAX(p."createdAt") AS newest_open_at
FROM "Period" p
LEFT JOIN "User" u ON u."id" = p."userId"
WHERE p."status" = 'OPEN'
GROUP BY p."userId", u."email"
HAVING COUNT(*) > 1
ORDER BY open_periods_count DESC;
