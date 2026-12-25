# Telegram

Settings > Telegram Integration sends work events to groups or channels, and to people who link their own account. It uses the official Bot API directly.

## Set up

1. In Telegram, talk to **@BotFather**, send `/newbot` and copy the token.
2. The server needs `WMS_ENCRYPTION_KEY`, and `WMS_APP_URL` (address of the web app) for links in messages. The worker must run.
3. Configuration: enter the token. It is stored encrypted and never shown again.
4. Add the bot to the group (for a channel: as an administrator), then add a destination with its chat ID: a number starting with `-`, or `@channelname`. Topic ID is only for groups with topics.
5. Test connection, then turn on Telegram messages.
6. Notification events: choose what is sent and where. Without a choice it goes to the default destination.

People link themselves under Settings > Notifications > Link account. The link works once, for 10 minutes. The bot must not be used by another program at the same time (webhook or polling), otherwise linking fails.

| Permission | Allows |
| --- | --- |
| `telegram.manage` | Token, destinations, tests |
| `telegram.events` | Events and texts |
| `telegram.logs` | Delivery logs |
| `telegram.retry` | Sending failed messages again |

## Texts

Every event has an English and a Khmer text; messages use one or both. `{variables}` come from a fixed list per event. Reasons, leave types, document names, tokens and passwords are not in that list, so no text can contain them. Personal messages only say what kind of thing happened, with a link.

## How it works

An event is written to the table `telegram_outbox` together with the change that caused it. The worker sends it afterwards, so a Telegram problem never undoes or slows down work. Each event has a key, so it isn't queued twice. Network errors, rate limits and Telegram's own errors are retried up to 6 times over about 7 hours; a wrong chat or a removed bot is not. If the answer was lost, the message is marked as failed rather than sent twice. Logs are kept for 90 days.

## Which events work today

| Events | State |
| --- | --- |
| Check-in, check-out, late, left early, absent, missing check-out, daily summary | Sent |
| Backup and restore results, important alerts | Sent |
| Task due or overdue, meeting reminder | Sent for records in the database, but there is no API yet to create them |
| Requests, projects, task assigned/completed, meetings, documents | Texts and settings are ready. Sent once these modules have a server API |

A connection to the real Telegram has **not** been tried: the automated tests use a stand-in. Do steps 1–5 with a test group first.
