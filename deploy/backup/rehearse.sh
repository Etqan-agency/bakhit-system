#!/bin/sh
# rehearse.sh [dump]: opens a backup in a database of its own next to the real one, looks at what is in it, removes it.
set -eu
dump=${1:-$(ls -t /backups/db-*.dump 2> /dev/null | head -1)}
[ -n "$dump" ] || { echo "There is no backup yet."; exit 1; }
into=crm_rehearsal
trap 'psql -q -d postgres -c "drop database if exists $into with (force)"' EXIT
restore.sh "$dump" "$into"
ask() { psql -d "$into" -Atc "$1"; }
echo "$(basename "$dump")"
echo "  accounts:  $(ask 'select count(*) from users')"
echo "  customers: $(ask 'select count(*) from customers')"
echo "  history:   $(ask 'select count(*) || coalesce($$, last on $$ || max(at)::date, $$$$) from events')"
[ "$(ask 'select count(*) from users')" -gt 0 ] || { echo "  FAILED: no accounts in it"; exit 1; }
missing=0
for line in $(ask 'select storage_key || $$:$$ || size from files'); do
  [ "$(stat -c %s "/backups/files/${line%:*}" 2> /dev/null)" = "${line#*:}" ] || missing=$((missing + 1))
done
echo "  files:     $(ask 'select count(*) from files'), missing or incomplete: $missing"
[ "$missing" = 0 ] || { echo "  FAILED: some uploaded files are not in the backup"; exit 1; }
echo "  OK, it can be restored."
