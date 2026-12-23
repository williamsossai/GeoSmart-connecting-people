-- GeoSmart Mobile Authentication: Server-Side SMS Quota, Reservations & Billing Sync
-- Run this script once in your Supabase SQL Editor before enabling Mobile Auth in production.
-- All tables have Row Level Security (RLS) enabled with NO public/anon policies,
-- so only the trusted GeoSmart Express backend (using SUPABASE_SECRET_KEY) can read or write them.

-- 1. Singleton configuration table (defaults: 10 SMS/day, £0/month limit, Unlimited disabled, Midnight UTC)
CREATE TABLE IF NOT EXISTS public.sms_quota_config (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  daily_limit_mode TEXT NOT NULL DEFAULT '10' CHECK (daily_limit_mode IN ('5', '10', '20', '50', 'unlimited')),
  daily_limit_value INTEGER DEFAULT 10 CHECK (daily_limit_value IS NULL OR daily_limit_value IN (5, 10, 20, 50)),
  unlimited_confirmed_at TIMESTAMPTZ,
  unlimited_confirmed_by_email TEXT,
  monthly_spending_limit_gbp NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (monthly_spending_limit_gbp >= 0),
  reset_schedule TEXT NOT NULL DEFAULT 'midnight_utc' CHECK (reset_schedule = 'midnight_utc'),
  auto_suspended_reason TEXT CHECK (auto_suspended_reason IS NULL OR auto_suspended_reason IN ('spending_limit')),
  auto_suspended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by_uid TEXT,
  updated_by_email TEXT
);

INSERT INTO public.sms_quota_config (
  id, enabled, daily_limit_mode, daily_limit_value, monthly_spending_limit_gbp, reset_schedule
)
VALUES ('default', TRUE, '10', 10, 0.00, 'midnight_utc')
ON CONFLICT (id) DO NOTHING;

-- 2. SMS reservation & attempt ledger (never stores raw phone numbers or OTP codes)
CREATE TABLE IF NOT EXISTS public.sms_reservations (
  id TEXT PRIMARY KEY,
  reservation_token_hash TEXT NOT NULL,
  utc_date TEXT NOT NULL,      -- YYYY-MM-DD (UTC)
  utc_month TEXT NOT NULL,     -- YYYY-MM (UTC)
  status TEXT NOT NULL CHECK (status IN ('reserved', 'initiated', 'failed', 'released', 'expired')),
  purpose TEXT NOT NULL DEFAULT 'signin' CHECK (purpose IN ('signin', 'link')),
  country_iso TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  uid_hash TEXT,
  is_test_number BOOLEAN NOT NULL DEFAULT FALSE,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_reservations_utc_date_status
  ON public.sms_reservations (utc_date, status);

CREATE INDEX IF NOT EXISTS idx_sms_reservations_utc_month_status
  ON public.sms_reservations (utc_month, status);

CREATE INDEX IF NOT EXISTS idx_sms_reservations_phone_created
  ON public.sms_reservations (phone_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sms_reservations_ip_created
  ON public.sms_reservations (ip_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sms_reservations_uid_created
  ON public.sms_reservations (uid_hash, created_at DESC)
  WHERE uid_hash IS NOT NULL;

-- 3. Cloud Billing BigQuery sync snapshots (keyed by UTC month YYYY-MM)
CREATE TABLE IF NOT EXISTS public.sms_billing_snapshots (
  month_key TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('ok', 'unavailable', 'stale', 'error')),
  source TEXT NOT NULL CHECK (source IN ('bigquery', 'unconfigured')),
  actual_expenditure_gbp NUMERIC(12, 4),
  raw_currency TEXT,
  raw_amount NUMERIC(12, 4),
  deduped_row_count INTEGER NOT NULL DEFAULT 0,
  latest_usage_end_time TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Server-side audit & suspension events (for server-triggered spending suspensions & admin review)
CREATE TABLE IF NOT EXISTS public.sms_server_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  actor_email TEXT,
  previous_value TEXT,
  new_value TEXT,
  reason TEXT NOT NULL,
  acknowledged_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_server_events_created
  ON public.sms_server_events (created_at DESC);

-- Enable RLS on all tables (no anon/authenticated policies => denied to all browser clients)
ALTER TABLE public.sms_quota_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_billing_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_server_events ENABLE ROW LEVEL SECURITY;

-- 5. Atomic reservation RPC with row-level lock on sms_quota_config('default')
-- Guarantees concurrent requests can NEVER exceed the configured daily limit or zero-cost allowance.
CREATE OR REPLACE FUNCTION public.reserve_sms_quota(
  p_reservation_id TEXT,
  p_token_hash TEXT,
  p_utc_date TEXT,
  p_utc_month TEXT,
  p_purpose TEXT,
  p_country_iso TEXT,
  p_phone_hash TEXT,
  p_ip_hash TEXT,
  p_uid_hash TEXT,
  p_is_test_number BOOLEAN,
  p_ttl_seconds INTEGER DEFAULT 90,
  p_free_daily_allowance INTEGER DEFAULT 10,
  p_estimated_unit_cost_gbp NUMERIC DEFAULT 0.05
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cfg public.sms_quota_config%ROWTYPE;
  v_billing public.sms_billing_snapshots%ROWTYPE;
  v_has_billing BOOLEAN := FALSE;
  v_now TIMESTAMPTZ := NOW();
  v_active_today INTEGER := 0;
  v_effective_limit INTEGER := 10;
  v_phone_active INTEGER := 0;
  v_phone_recent INTEGER := 0;
  v_phone_hour INTEGER := 0;
  v_phone_day INTEGER := 0;
  v_ip_15m INTEGER := 0;
  v_ip_day INTEGER := 0;
  v_uid_hour INTEGER := 0;
  v_uid_day INTEGER := 0;
  v_paid_requests_month INTEGER := 0;
  v_estimated_pending NUMERIC := 0;
  v_billing_stale BOOLEAN := TRUE;
BEGIN
  -- Serialize all concurrent SMS quota checks on the singleton config row
  SELECT * INTO v_cfg
  FROM public.sms_quota_config
  WHERE id = 'default'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'CONFIG_MISSING');
  END IF;

  -- Expire abandoned reservations older than their TTL
  UPDATE public.sms_reservations
  SET status = 'expired', updated_at = v_now
  WHERE status = 'reserved' AND expires_at <= v_now;

  -- Master switch check
  IF NOT v_cfg.enabled THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'DISABLED_BY_ADMIN');
  END IF;

  -- Existing spending suspension check
  IF v_cfg.auto_suspended_reason = 'spending_limit' THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'SPENDING_LIMIT_REACHED');
  END IF;

  -- Count active (reserved + initiated) SMS requests today (UTC)
  SELECT COUNT(*) INTO v_active_today
  FROM public.sms_reservations
  WHERE utc_date = p_utc_date
    AND status IN ('reserved', 'initiated');

  -- Daily quota limit check
  IF v_cfg.daily_limit_mode <> 'unlimited' THEN
    v_effective_limit := COALESCE(v_cfg.daily_limit_value, 10);
    IF v_active_today >= v_effective_limit THEN
      RETURN jsonb_build_object(
        'allowed', FALSE,
        'code', 'DAILY_QUOTA_EXHAUSTED',
        'usedToday', v_active_today,
        'dailyLimit', v_effective_limit
      );
    END IF;
  END IF;

  -- Load latest billing snapshot for current UTC month
  SELECT * INTO v_billing
  FROM public.sms_billing_snapshots
  WHERE month_key = p_utc_month;
  v_has_billing := FOUND;

  IF v_has_billing
     AND v_billing.status = 'ok'
     AND v_billing.actual_expenditure_gbp IS NOT NULL
     AND v_billing.last_synced_at IS NOT NULL
     AND v_billing.last_synced_at >= (v_now - INTERVAL '24 hours') THEN
    v_billing_stale := FALSE;
  END IF;

  -- If actual billing already meets or exceeds a configured positive spending limit, auto-suspend immediately
  IF v_cfg.monthly_spending_limit_gbp > 0
     AND NOT v_billing_stale
     AND v_billing.actual_expenditure_gbp >= v_cfg.monthly_spending_limit_gbp THEN
    UPDATE public.sms_quota_config
    SET auto_suspended_reason = 'spending_limit',
        auto_suspended_at = v_now,
        updated_at = v_now
    WHERE id = 'default';

    INSERT INTO public.sms_server_events (id, event_type, actor_email, previous_value, new_value, reason)
    VALUES (
      'evt_' || replace(gen_random_uuid()::TEXT, '-', ''),
      'MOBILE_AUTH_AUTO_SUSPENDED',
      'system@geosmart',
      'active',
      'suspended (spending_limit)',
      format('Automatic suspension: monthly billing expenditure (£%s) reached configured limit (£%s).',
        round(v_billing.actual_expenditure_gbp, 2), round(v_cfg.monthly_spending_limit_gbp, 2))
    );

    RETURN jsonb_build_object('allowed', FALSE, 'code', 'SPENDING_LIMIT_REACHED');
  END IF;

  -- Spending protection once the zero-cost daily allowance (10) is exhausted
  IF v_active_today >= p_free_daily_allowance THEN
    IF v_cfg.monthly_spending_limit_gbp <= 0 THEN
      RETURN jsonb_build_object(
        'allowed', FALSE,
        'code', 'ZERO_COST_SPENDING_LIMIT',
        'usedToday', v_active_today
      );
    END IF;

    -- Fail closed if billing data is unavailable or stale
    IF v_billing_stale THEN
      RETURN jsonb_build_object(
        'allowed', FALSE,
        'code', 'BILLING_DATA_UNAVAILABLE',
        'usedToday', v_active_today
      );
    END IF;

    -- Estimate pending cost for paid requests above daily free allowance this month
    SELECT COALESCE(SUM(GREATEST(day_cnt - p_free_daily_allowance, 0)), 0)
    INTO v_paid_requests_month
    FROM (
      SELECT utc_date, COUNT(*) AS day_cnt
      FROM public.sms_reservations
      WHERE utc_month = p_utc_month
        AND status IN ('reserved', 'initiated')
      GROUP BY utc_date
    ) per_day;

    v_estimated_pending := (v_paid_requests_month + 1) * p_estimated_unit_cost_gbp;

    IF (v_billing.actual_expenditure_gbp + v_estimated_pending) > v_cfg.monthly_spending_limit_gbp THEN
      UPDATE public.sms_quota_config
      SET auto_suspended_reason = 'spending_limit',
          auto_suspended_at = v_now,
          updated_at = v_now
      WHERE id = 'default';

      INSERT INTO public.sms_server_events (id, event_type, actor_email, previous_value, new_value, reason)
      VALUES (
        'evt_' || replace(gen_random_uuid()::TEXT, '-', ''),
        'MOBILE_AUTH_AUTO_SUSPENDED',
        'system@geosmart',
        'active',
        'suspended (spending_limit)',
        format('Automatic suspension: actual + estimated SMS spend (£%s) would exceed limit (£%s).',
          round(v_billing.actual_expenditure_gbp + v_estimated_pending, 2),
          round(v_cfg.monthly_spending_limit_gbp, 2))
      );

      RETURN jsonb_build_object('allowed', FALSE, 'code', 'SPENDING_LIMIT_REACHED');
    END IF;
  END IF;

  -- Per-phone rate limiting
  SELECT COUNT(*) INTO v_phone_active
  FROM public.sms_reservations
  WHERE phone_hash = p_phone_hash AND status = 'reserved' AND expires_at > v_now;
  IF v_phone_active >= 1 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'PHONE_COOLDOWN');
  END IF;

  SELECT COUNT(*) INTO v_phone_recent
  FROM public.sms_reservations
  WHERE phone_hash = p_phone_hash
    AND status IN ('reserved', 'initiated')
    AND created_at >= (v_now - INTERVAL '45 seconds');
  IF v_phone_recent >= 1 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'PHONE_COOLDOWN');
  END IF;

  SELECT COUNT(*) INTO v_phone_hour
  FROM public.sms_reservations
  WHERE phone_hash = p_phone_hash
    AND status IN ('reserved', 'initiated')
    AND created_at >= (v_now - INTERVAL '1 hour');
  IF v_phone_hour >= 3 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'RATE_LIMITED_PHONE');
  END IF;

  SELECT COUNT(*) INTO v_phone_day
  FROM public.sms_reservations
  WHERE phone_hash = p_phone_hash
    AND utc_date = p_utc_date
    AND status IN ('reserved', 'initiated');
  IF v_phone_day >= 5 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'RATE_LIMITED_PHONE');
  END IF;

  -- Per-IP rate limiting
  SELECT COUNT(*) INTO v_ip_15m
  FROM public.sms_reservations
  WHERE ip_hash = p_ip_hash
    AND status IN ('reserved', 'initiated')
    AND created_at >= (v_now - INTERVAL '15 minutes');
  IF v_ip_15m >= 5 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'RATE_LIMITED_IP');
  END IF;

  SELECT COUNT(*) INTO v_ip_day
  FROM public.sms_reservations
  WHERE ip_hash = p_ip_hash
    AND utc_date = p_utc_date
    AND status IN ('reserved', 'initiated');
  IF v_ip_day >= 8 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'RATE_LIMITED_IP');
  END IF;

  -- Per-UID rate limiting (for account linking)
  IF p_uid_hash IS NOT NULL THEN
    SELECT COUNT(*) INTO v_uid_hour
    FROM public.sms_reservations
    WHERE uid_hash = p_uid_hash
      AND status IN ('reserved', 'initiated')
      AND created_at >= (v_now - INTERVAL '1 hour');
    IF v_uid_hour >= 3 THEN
      RETURN jsonb_build_object('allowed', FALSE, 'code', 'RATE_LIMITED_USER');
    END IF;

    SELECT COUNT(*) INTO v_uid_day
    FROM public.sms_reservations
    WHERE uid_hash = p_uid_hash
      AND utc_date = p_utc_date
      AND status IN ('reserved', 'initiated');
    IF v_uid_day >= 5 THEN
      RETURN jsonb_build_object('allowed', FALSE, 'code', 'RATE_LIMITED_USER');
    END IF;
  END IF;

  -- Insert atomic reservation
  INSERT INTO public.sms_reservations (
    id, reservation_token_hash, utc_date, utc_month, status, purpose,
    country_iso, phone_hash, ip_hash, uid_hash, is_test_number,
    created_at, expires_at, updated_at
  ) VALUES (
    p_reservation_id, p_token_hash, p_utc_date, p_utc_month, 'reserved', p_purpose,
    p_country_iso, p_phone_hash, p_ip_hash, p_uid_hash, p_is_test_number,
    v_now, v_now + make_interval(secs => GREATEST(30, LEAST(p_ttl_seconds, 300))), v_now
  );

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'reservationId', p_reservation_id,
    'usedToday', v_active_today + 1,
    'dailyLimitMode', v_cfg.daily_limit_mode,
    'dailyLimitValue', v_cfg.daily_limit_value
  );
END;
$$;
