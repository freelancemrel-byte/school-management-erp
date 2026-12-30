-- Access-token revocation counter: incremented on password/role/status change.
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
