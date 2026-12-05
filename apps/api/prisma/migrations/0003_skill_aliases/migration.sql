-- Phrases the offline CV parser matches; the real parser ignores them.
ALTER TABLE "skills" ADD COLUMN "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[];
