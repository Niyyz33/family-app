#!/bin/bash
# Tests the rules, then puts the server part live. (Shares a database project with the partner app; only ever touches fam_ things.)
set -e; cd "$(dirname "$0")"
node --test tests/core.test.js >/dev/null
cp core.js supabase/functions/family/core.js
supabase functions deploy family --project-ref udkbhgzmmnrwmadqakia --no-verify-jwt --use-api --yes
