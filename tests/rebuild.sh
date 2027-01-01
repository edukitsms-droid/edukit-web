#!/bin/bash
cd "$(dirname "$0")/.."; tests/pgstart.sh
psql -h /tmp -p 5544 -U pgu -d postgres -q -c "drop database if exists edu" -c "create database edu" 2>&1 | grep -v NOTICE
P="psql -h /tmp -p 5544 -U pgu -d edu -v ON_ERROR_STOP=1 -q"
export PGOPTIONS='-c client_min_messages=warning'
$P -f tests/stub_supabase.sql && for f in 00_extensions 01_tables 02_functions 03_rls 04_rpc 05_views 06_seed_defaults 07_storage; do $P -f supabase/$f.sql >/dev/null 2>/tmp/err.txt || { echo "FAIL $f"; cat /tmp/err.txt; exit 1; }; done; echo rebuilt
