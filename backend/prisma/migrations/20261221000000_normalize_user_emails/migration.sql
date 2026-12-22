-- Companion to the authController change (emails are now trimmed + lower-cased on register/login).
-- Without this, existing accounts stored as e.g. "Alice@X.com" could no longer log in.
--
-- Safe by construction: if two accounts differ only by case, the UNIQUE index makes this statement
-- fail and NOTHING is changed. Find and merge/rename such accounts first:
--   SELECT lower(trim("email")) AS email, COUNT(*) FROM "User" GROUP BY 1 HAVING COUNT(*) > 1;
UPDATE "User" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
