-- The cursor remains an event UUID. Resolve its timestamp in PostgreSQL to
-- preserve sub-millisecond precision when events share a page boundary.
CREATE INDEX admin_requests_recent_idx ON admin_module.requests (((data->>'createdAt')::bigint) DESC, id DESC);
CREATE INDEX admin_audit_recent_idx ON admin_module.audit (created_at DESC, id DESC);
CREATE INDEX developer_audit_recent_idx ON developer_private.audit (created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION admin_module.list_developer_audit(actor uuid, after_id uuid, page_size integer)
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
    WHERE after_id IS NULL OR (e.created_at,e.id) < (
      SELECT prev.created_at,prev.id FROM developer_private.audit prev WHERE prev.id=after_id
    )
    ORDER BY e.created_at DESC, e.id DESC LIMIT greatest(1, least(page_size, 101))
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
  ORDER BY e.created_at DESC, e.id DESC;
END;
$$;

REVOKE ALL ON FUNCTION admin_module.list_developer_audit(uuid,uuid,integer) FROM PUBLIC;
