-- Row count and a content checksum per application table, to compare a restored database with its source.
-- Same output on both sides = same data. Ordered, so the two outputs can be compared with diff.
\pset footer off
select string_agg(format(
  'select %L as table_name, count(*) as rows, coalesce(md5(string_agg(md5(t::text), '''' order by md5(t::text))), ''-'') as checksum from %I.%I t',
  table_schema || '.' || table_name, table_schema, table_name), ' union all ') || ' order by 1'
from information_schema.tables
where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
\gexec
