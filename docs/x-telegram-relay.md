# Veylora X → Telegram Announcements

Veylora owns the Telegram bot and its credentials. The relay reads only the public X timeline of the pinned Veylora account and sends the original link to the pinned Telegram topic, with Telegram's native preview enabled. It does not copy photos, claim a preview will render, read group messages, change Rose, or send to General. It includes original posts, quote posts and self-thread replies; excludes replies to other accounts and reposts. The first enabled invocation sets the no-backfill cutoff. A live test must verify the pinned account and destination before enabling the schedule.

## One-time setup

1. In Telegram, create a bot with [BotFather](https://t.me/BotFather). Leave group privacy enabled. Add the new bot as a regular member of Veylora Market with permission to send in Announcements. Do not grant it moderator/admin permissions for convenience. Verify the exact Bot API `chat_id` and Announcements `message_thread_id` using the direct topic link or a deliberately addressed setup command from that topic. Never use General or infer a topic from the group invite. If the topic doesn't permit member posting, review the permissions before making any changes.
2. Create a read-only X Developer app and supply its Bearer token and the numeric account ID for `veyloramarket` (verify via X's authenticated user lookup). Check the [X Developer Console](https://console.x.com/) for pricing, credits and the spending cap. No auto-recharge or purchase is required by this code. Set an explicit cap before enabling. Do not grant X write access.
3. Apply `supabase/migrations/20261204095800_x_telegram_relay.sql`. In Vercel project settings, set the server-only variables below. Use Sensitive when available and enter tokens directly there, never in a chat, repo file, build log, or shell transcript. Production and preview enablement should not overlap.
   - `VEYLORA_X_BEARER`, `VEYLORA_X_USER_ID`
   - `VEYLORA_TELEGRAM_BOT_TOKEN`, `VEYLORA_TELEGRAM_CHAT_ID`, `VEYLORA_TELEGRAM_ANNOUNCEMENTS_ID`
   - `VEYLORA_X_RELAY_SECRET`: generate at least 32 random characters; configure the same value in Supabase Vault as `veylora_x_relay_secret`. This is separate from the market cron secret.
   - Existing server-only Supabase URL and `SUPABASE_SERVICE_ROLE_KEY`.
   - `VEYLORA_X_RELAY_ENABLED`: unset or false until ready to test, true only on the single intended deployment.
4. Once deployment, credentials and chat/topic are verified, make one authenticated POST to `/api/cron/x-to-telegram`. This initializes the cutoff. Use a new, approved X post for the end-to-end test. Verify it appears once in Announcements, not in General, and verify that a second invocation does not repost it. Do not turn on polling if any verification fails.

## Schedule after the live test

Run in Supabase SQL editor after confirmation. This uses the canonical production website where the reviewed route is deployed, not a disposable preview. Register only one job by this name.

```sql
select cron.schedule(
  'veylora-x-to-telegram', '*/5 * * * *',
  $job$
    select net.http_post(
      url := 'https://veyloramarket.xyz/api/cron/x-to-telegram',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'veylora_x_relay_secret' limit 1
        ), 'Content-Type', 'application/json'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    )
    where exists (select 1 from vault.decrypted_secrets where name = 'veylora_x_relay_secret');
  $job$
);
```

Stop using `select cron.unschedule('veylora-x-to-telegram');`, and disable the server flag. Keep the checkpoint if you want to resume from where it stopped, or review/reset the cutoff to avoid backfill. A Telegram timeout or unexpected response leaves a pending reservation and pauses forwarding until a human checks Announcements. If delivered, move `after_id` to `pending_id`, record the Telegram message ID, and clear `pending_id`. If definitely not delivered, clear only `pending_id`; if still uncertain leave it paused. Check Vercel logs for stable error codes; request URLs, tokens and post text are not logged by the relay.

Run the isolated service tests with `node --test tests/x-telegram-relay.test.mjs`.
