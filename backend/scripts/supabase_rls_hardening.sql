-- CampusGuard Supabase Data API (PostgREST) Lockdown Script
-- Run once after `alembic upgrade head` on Supabase PostgreSQL (idempotent).
-- Purpose:
--   1. Enable Row Level Security (RLS) strictly on CampusGuard's 21 tables
--      (default-deny for Supabase Data API `anon` and `authenticated` roles since zero permissive policies exist).
--   2. Explicitly revoke table grants on every CampusGuard table (and default table/sequence
--      privileges for newly created objects) from `anon`, `authenticated`, and `PUBLIC`.
--   3. Avoid blanket schema-wide `REVOKE USAGE` or `REVOKE ALL ON ALL FUNCTIONS` so
--      unrelated Supabase managed helpers (e.g., `rls_auto_enable`), extensions, `storage`,
--      `auth`, and `realtime` services are never disrupted.
--   4. Preserve FastAPI backend access through the privileged `postgres` connection.

BEGIN;

ALTER TABLE IF EXISTS public.alembic_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.admin_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.email_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.login_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.incident_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.incident_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.incident_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.incident_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.login_anomalies ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.scan_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.demo_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.privacy_grievances ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.investigation_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.investigations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.investigation_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.response_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.approval_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.monitoring_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.monitoring_exposures ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.monitoring_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.awareness_module_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.awareness_quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.awareness_preferences ENABLE ROW LEVEL SECURITY;

-- Restrict table-level Data API grants and future table/sequence defaults strictly for CampusGuard tables.
DO $$
DECLARE
    campusguard_tables TEXT[] := ARRAY[
        'alembic_version',
        'institutions',
        'departments',
        'users',
        'admin_invitations',
        'audit_logs',
        'email_verification_tokens',
        'password_reset_tokens',
        'login_history',
        'refresh_tokens',
        'staff_profiles',
        'student_profiles',
        'incident_counters',
        'incidents',
        'incident_attachments',
        'incident_events',
        'incident_notes',
        'notifications',
        'login_anomalies',
        'scan_results',
        'demo_workspaces',
        'consent_records',
        'privacy_grievances',
        'investigation_counters',
        'investigations',
        'investigation_evidence',
        'response_recommendations',
        'approval_decisions',
        'monitoring_workspaces',
        'monitoring_exposures',
        'monitoring_events',
        'awareness_module_progress',
        'awareness_quiz_attempts',
        'awareness_preferences'
    ];
    tbl_name TEXT;
    has_anon BOOLEAN;
    has_authenticated BOOLEAN;
BEGIN
    SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
    SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_authenticated;

    FOREACH tbl_name IN ARRAY campusguard_tables
    LOOP
        IF to_regclass('public.' || quote_ident(tbl_name)) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl_name);
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC;', tbl_name);
            IF has_anon THEN
                EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl_name);
            END IF;
            IF has_authenticated THEN
                EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated;', tbl_name);
            END IF;
        END IF;
    END LOOP;

    IF has_anon THEN
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
    END IF;

    IF has_authenticated THEN
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated;
    END IF;

    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
END $$;

COMMIT;
