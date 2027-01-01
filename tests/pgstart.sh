#!/bin/bash
# start the local test Postgres if it is not running
B=/usr/lib/postgresql/16/bin
psql -h /tmp -p 5544 -U pgu -d edu -c 'select 1' >/dev/null 2>&1 || { su pgu -c "$B/pg_ctl -D /tmp/pgdata -o '-p 5544 -k /tmp' -l /tmp/pg.log start" >/dev/null 2>&1; sleep 3; }
