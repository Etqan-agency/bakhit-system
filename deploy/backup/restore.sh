#!/bin/sh
# restore.sh <dump> <database>: a backup into an empty database of that name, replacing the one that is there.
set -eu
dump="/backups/$(basename "$1")"
into=$2
[ -r "$dump" ] || { echo "No such backup: $1"; exit 1; }
# Before anything is dropped
pg_restore --list "$dump" > /dev/null
psql -q -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists \"$into\" with (force)" -c "create database \"$into\""
pg_restore --exit-on-error --no-owner --dbname="$into" "$dump"
