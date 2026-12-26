# Connect SnapTrade locally

Use Node 24, a Supabase project, a SnapTrade Commercial **Test OAuth app**, and a SnapTrade Personal workspace with a connected Sandbox or test brokerage.

## Upgrade an existing M5 project

**Migration 004 permanently removes all old saved analyses and draft comparisons across the project.** It keeps active questionnaire answers, account connections and corrections.

1. Stop old Ontrac instances. Verify the project in Supabase.
2. Open **SQL Editor → New query**. Paste [004_privacy.sql](../db/migrations/004_privacy.sql) and run it once as the database owner. Both new tables enable RLS. Never rerun 003.
3. Check that `saved_goals` and `snaptrade_consents` exist under `ontrac`. The `saved_analyses` table and `goal_drafts.latest_comparison` column should be gone.
4. Restart Ontrac. Review and accept the current terms before reconnecting. Keep existing credentials and encryption keys.

Backups can outlive database deletions. Confirm expiry and restoration controls before release. After restoring a pre-004 backup, reapply 004 and honor later deletion requests before enabling access.

## 1. Register the Test OAuth app

1. Open the [SnapTrade Dashboard](https://dashboard.snaptrade.com/). In the Commercial workspace, open **OAuth Apps** and create or select your **Test** app.
2. Add this exact redirect URI, including the path and port.

   `http://127.0.0.1:3000/oauth/snaptrade/callback`

3. Save the Test app's client ID and client secret for step 3. If the secret is lost, rotate it in the dashboard. The app requests only `read openid`.
4. In your Personal workspace, connect the **SnapTrade Sandbox** brokerage or another account you're authorized to test. The Test app has up to five users. Use a second Personal user for the isolation check.

[SnapTrade registration and local testing guide](https://docs.snaptrade.com/docs/oauth-apps#test-locally)

## 2. Set up Supabase Postgres

1. Create or open your [Supabase project](https://supabase.com/dashboard/projects). Open **Connect → Session pooler** and copy the host and project reference.
2. For a **new, empty project only**, run the migrations in order as the Supabase admin. Substitute the host and project reference. Enter the admin database password when prompted.

   ```sh
   PGSSLMODE=verify-full PGSSLROOTCERT=system psql -X -W \
     -h POOLER_HOST -p 5432 -U postgres.PROJECT_REF -d postgres \
     -v ON_ERROR_STOP=1 -f db/migrations/001_snaptrade.sql \
     -f db/migrations/002_classifications.sql -f db/migrations/003_saved_analyses.sql \
     -f db/migrations/004_privacy.sql
   ```

3. Connect again with the same host, port, user and database, leaving off `-f`. At the `psql` prompt, run `\password ontrac_runtime`, set a different strong password, then run `\q`.
4. For the app's database URL, use the **Transaction pooler**, port `6543`, and the restricted username `ontrac_runtime.PROJECT_REF`. Use the runtime password and URL-encode special characters. Keep TLS certificate verification enabled. If your system requires the project CA, download it from Supabase and put the PEM in `ONTRAC_DATABASE_CA` with line breaks encoded as `\n`.

Keep the `ontrac` schema out of the Supabase Data API's exposed schemas.

[Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)

## 3. Start Ontrac

```sh
cp .env.example .env.local
openssl rand -base64 32
```

Fill the ignored `.env.local` with the client ID, client secret, runtime URL and generated token key. Keep the origin at `http://127.0.0.1:3000` and the key version at `v1`. Keep the configuration in this file or a secret store.

```dotenv
ONTRAC_APP_ORIGIN=http://127.0.0.1:3000
ONTRAC_DATABASE_URL=postgresql://ontrac_runtime.PROJECT_REF:URL_ENCODED_RUNTIME_PASSWORD@POOLER_HOST:6543/postgres
SNAPTRADE_OAUTH_CLIENT_ID=TEST_CLIENT_ID
SNAPTRADE_OAUTH_CLIENT_SECRET=TEST_CLIENT_SECRET
ONTRAC_TOKEN_KEY=BASE64_TOKEN_KEY
ONTRAC_TOKEN_KEY_VERSION=v1
```

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://127.0.0.1:3000) using the registered host and port. Complete the questionnaire and choose **Continue to accounts**, review the terms and select **Agree and Continue**. Approve the read-only grant in the Personal workspace.

## Live M3 checks

1. **Connect and cancel.** Confirm consent lists read access and identity. Cancel once and confirm Review answers survive. Connect, select an account, and check the positions and cash under **Account totals and holdings** against SnapTrade.
2. **Compare selections.** Compare one and then two accounts. Check the USD holdings, cash, and reported totals at their source times. Check an empty account and a fund without a verified USD value. For simple long stocks and ETFs, check shares × USD price. ETFs with unverified asset splits count toward the total as Unknown. Check cash equivalents appear only once. [Positions reference](https://docs.snaptrade.com/reference/Account%20Information/AccountInformation_getAllAccountPositions) · [Balances reference](https://docs.snaptrade.com/reference/Account%20Information/AccountInformation_getAccountBalancesV2)
3. **Refresh and isolate.** Refresh accounts after adding or repairing a brokerage in Personal. The app rereads available snapshots, which can be cached. Use a separate browser profile for a second Personal user and verify that only their accounts appear. Disconnect, confirm the app can no longer read accounts and verify the grant is revoked in SnapTrade. Reconnect and check the questionnaire answers.

Record sanitized totals, timestamps and pass/fail outcomes in the milestone. Leave credentials, account numbers and raw provider payloads out of Git.
