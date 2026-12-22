CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
-- Keep in step with src/lib/arabic.ts
CREATE FUNCTION ar_normalize(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(lower(translate(
    regexp_replace(value, '[\u064B-\u065F\u0670\u0640]', '', 'g'),
    'أإآٱىئؤة٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    'ااااييوه01234567890123456789'
  )), '\s+', ' ', 'g'))
$$;
