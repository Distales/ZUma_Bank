-- Keep foreign keys and immutable financial history after access is removed.
ALTER TABLE users ADD COLUMN deleted_at timestamptz;
ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_deleted_identity_check CHECK (
  (deleted_at IS NULL AND phone IS NOT NULL) OR
  (deleted_at IS NOT NULL AND phone IS NULL AND blocked AND role='client')
);

ALTER TABLE accounts DROP CONSTRAINT accounts_status_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_status_check CHECK (status IN ('active', 'blocked', 'closed'));
ALTER TABLE accounts ADD CONSTRAINT accounts_closed_primary_check CHECK (status <> 'closed' OR NOT is_primary);

-- The runtime role can call this limited projection but still lacks SELECT on
-- the private journal. The authorized actor is rechecked inside PostgreSQL.
CREATE FUNCTION admin_module.list_developer_audit(actor uuid, after_id uuid, page_size integer)
RETURNS TABLE (
  id uuid, "actorId" uuid, "actorUsername" text, action text, "targetId" uuid,
  "targetType" text, "targetUsername" text, "createdAt" timestamptz,
  outcome text, reason text, "operationId" uuid
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id=actor AND u.role='superadmin'
                 AND NOT u.blocked AND u.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Developer audit is restricted' USING ERRCODE='42501';
  END IF;

  RETURN QUERY
  WITH events AS MATERIALIZED (
    SELECT e.id, e.actor_id, e.action, e.created_at, e.operation_id
    FROM developer_private.audit e
    WHERE after_id IS NULL OR e.id > after_id
    ORDER BY e.id LIMIT greatest(1, least(page_size, 101))
  ), targets AS (
    SELECT e.*,
      CASE WHEN e.action->>'accountId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        THEN (e.action->>'accountId')::uuid END AS account_id,
      CASE WHEN e.action->>'userId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        THEN (e.action->>'userId')::uuid END AS user_id
    FROM events e
  )
  SELECT e.id, e.actor_id, who.username::text, e.action->>'type',
         coalesce(e.account_id, e.user_id),
         CASE WHEN e.account_id IS NOT NULL THEN 'account' WHEN e.user_id IS NOT NULL THEN 'user' END,
         target.username::text, e.created_at, 'executed'::text, e.action->>'reason', e.operation_id
  FROM targets e
  LEFT JOIN public.users who ON who.id=e.actor_id AND who.deleted_at IS NULL
  LEFT JOIN public.accounts a ON a.id=e.account_id
  LEFT JOIN public.users target ON target.id=coalesce(e.user_id,a.user_id) AND target.deleted_at IS NULL
  ORDER BY e.id;
END;
$$;

REVOKE ALL ON FUNCTION admin_module.list_developer_audit(uuid,uuid,integer) FROM PUBLIC;
