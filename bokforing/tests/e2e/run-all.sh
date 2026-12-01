#!/bin/bash
# Kör alla E2E-sviter mot en TOM databas. Förutsätter att DATABASE_URL pekar på en testdatabas
# och att `npm run build` är körd. Startar servern med testinställningar och en fejkad bank.
set -e
cd "$(dirname "$0")/../.."
OUT=${OUT:-$(mktemp -d)}
PORT=${PORT:-3100}
openssl genrsa -out "$OUT/eb.key" 2048 2>/dev/null
openssl rsa -in "$OUT/eb.key" -pubout -out "$OUT/eb.pub" 2>/dev/null
export RESEND_WEBHOOK_SECRET=whsec_$(openssl rand -base64 24)
export EB_PUBLIC_KEY=$(base64 -w0 "$OUT/eb.pub")
# Pushnotiser: egna VAPID-nycklar och en pushtjänst på localhost i testet
VAPID=$(node -e "const w=require('web-push');const k=w.generateVAPIDKeys();console.log(k.publicKey+' '+k.privateKey)")
export VAPID_PUBLIC_KEY=${VAPID% *} VAPID_PRIVATE_KEY=${VAPID#* }
# Låst klocka: med faketime körs servern och testerna som om det vore den 1 december innevarande år, så att testerna
# inte beror på vilken dag de körs. Skattetabellen hämtas först med riktig tid (Skatteverket nås inte med låst klocka).
# E2E_PIN_DATE=0 stänger av låsningen.
PIN=()
if command -v faketime >/dev/null 2>&1 && [ "${E2E_PIN_DATE:-1}" != "0" ]; then
  PIN_YEAR=$(date +%Y)
  node scripts/e2e-seed-taxtables.mjs "$PIN_YEAR"
  PIN=(faketime "${PIN_YEAR}-12-01 10:00:00")
  export E2E_OFFLINE_TAXTABLES=1
  echo "Klockan är låst till ${PIN_YEAR}-12-01 för testerna"
fi
# Egen processgrupp så att hela servern (även next-server) stoppas efteråt
setsid env WEBHOOK_ALLOW_INSECURE=1 SSO_ALLOW_INSECURE=1 CREDIT_API_URL=http://localhost:3318 VIES_API_URL=http://localhost:3320 VIES_ALLOW_INSECURE=1 CREDIT_API_KEY=credit-key CREDIT_ALLOW_INSECURE=1 CREDIT_WEBHOOK_SECRET=creditsecret SKV_API_URL=http://localhost:3308 SKV_CLIENT_ID=skv-test SKV_CLIENT_SECRET=skv-secret AUTHORITY_ALLOW_INSECURE=1 PEPPOL_AP_URL=http://localhost:3309 PEPPOL_AP_KEY=ap-test PEPPOL_AP_WEBHOOK_SECRET=apsecret PEPPOL_AP_ALLOW_INSECURE=1 PAYPROVIDER_TEST_URL=http://localhost:3310 BV_INFO_URL=http://localhost:3311 BV_INFO_KEY=bv-info FACTORING_API_URL=http://localhost:3316 FACTORING_API_KEY=fact-key FACTORING_WEBHOOK_SECRET=factsecret FACTORING_ALLOW_INSECURE=1 KIVRA_API_URL=http://localhost:3315 KIVRA_CLIENT_ID=kivra KIVRA_CLIENT_SECRET=kivrasecret KIVRA_TENANT_KEY=tenant1 KIVRA_ALLOW_INSECURE=1 SWISH_API_URL=http://localhost:3312 SWISH_ALLOW_INSECURE=1 SMS_API_URL=http://localhost:3313/a1/sms SMS_API_USER=sms-user SMS_API_PASSWORD=sms-pass SMS_ALLOW_INSECURE=1 INKASSO_API_URL=http://localhost:3314 INKASSO_API_KEY=ink-key INKASSO_ALLOW_INSECURE=1 INKASSO_WEBHOOK_SECRET=inksecret PUSH_ALLOW_INSECURE=1 BANKID_OIDC_ISSUER=http://localhost:3307 BANKID_CLIENT_ID=test-client BANKID_CLIENT_SECRET=test-secret BANKID_ALLOW_INSECURE=1 VAPID_SUBJECT=mailto:test@example.com CRON_SECRET=testcron BILLING_ENFORCED=true STRIPE_SECRET_KEY=sk_test_x STRIPE_API_URL=http://localhost:3302 STRIPE_WEBHOOK_SECRET=whsec_test STRIPE_CONNECT_WEBHOOK_SECRET=whsec_connect OPS_ADMIN_USER_IDS=1 INBOX_DOMAIN=inbox.test RESEND_WEBHOOK_SECRET=$RESEND_WEBHOOK_SECRET RESEND_API_KEY=re_test RESEND_API_URL=http://localhost:3303 ANTHROPIC_API_KEY=sk-ant-test ANTHROPIC_BASE_URL=http://localhost:3304 ENABLEBANKING_APP_ID=test-app ENABLEBANKING_API_URL=http://localhost:3301 \
  ENABLEBANKING_PRIVATE_KEY=$(base64 -w0 "$OUT/eb.key") PORT=$PORT "${PIN[@]}" npx next start -p $PORT > "$OUT/server.log" 2>&1 &
SERVER=$!
trap 'kill -- -$SERVER 2>/dev/null' EXIT
sleep 4
export BASE_URL=http://localhost:$PORT
for t in flow api passkey bank-hr simple cash time lonerevision lager marknad projekt crm resurser processer saas betalning trygghet inkorg rotbank byra drift lansering omgang2 omgang3 omgang4 omgang5 omgang6 omgang7 omgang8 omgang9 omgang10 omgang11 omgang12 omgang13 omgang14 omgang15 omgang16 omgang17 omgang18 omgang19 omgang20 omgang21 omgang22 omgang23 omgang24 omgang25 omgang26 omgang27 omgang28 omgang29 omgang30 omgang31 omgang32 omgang33 omgang34 omgang35 omgang36 omgang37 omgang38 omgang39 omgang40 omgang41 omgang42 omgang43 omgang44; do
  echo "== $t"
  "${PIN[@]}" node tests/e2e/$t.cjs "$OUT"
done
echo "Alla E2E-sviter gick igenom. Serverlogg: $OUT/server.log"
