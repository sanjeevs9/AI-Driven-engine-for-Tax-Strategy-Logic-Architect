-- Bootstraps the database with required extensions.
-- Runs automatically on first container start (see docker-compose.yml).
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
