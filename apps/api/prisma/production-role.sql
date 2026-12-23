-- Database roles in production.
--
-- Migrations run as the owner of the schema. The API connects as a separate role that owns
-- nothing, so it can neither change audit_log rows nor drop the triggers that protect them.
--
-- 1. Once, as a superuser: CREATE ROLE kidpassport_app LOGIN PASSWORD '...';
-- 2. After every `prisma migrate deploy`, as the owner (the script can be repeated):
--    psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -v app_role=kidpassport_app \
--      -f apps/api/prisma/production-role.sql
-- 3. DATABASE_URL of the API uses kidpassport_app.

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_role";

REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_log FROM :"app_role";
REVOKE ALL ON public._prisma_migrations FROM :"app_role";

-- The only ways to delete audit rows; they check what may be deleted.
REVOKE ALL ON FUNCTION public.audit_purge_expired(), public.audit_purge_family(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.audit_purge_expired(), public.audit_purge_family(uuid) TO :"app_role";
