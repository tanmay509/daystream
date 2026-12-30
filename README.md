# Daystream · WhatsApp Daily Digest

Daystream links to your WhatsApp account as a companion device, archives available messages in MongoDB, and creates a daily brief of deadlines, meetings and other important updates. You can browse the archive and read briefs in the React dashboard. An email service delivers scheduled briefs to your chosen address.

## How it works

1. Scan the QR code in the dashboard to link WhatsApp.
2. The Node.js backend receives available history and new messages through Baileys. It stores message text, sender, chat, timestamp and reply context in MongoDB.
3. If Cloudinary is configured, supported media is uploaded as authenticated assets. Older history uploads are limited by `HISTORY_MEDIA_DAYS`; view-once media is not downloaded.
4. At the configured local time, the backend sends that calendar day's stored messages to your configured LLM provider. Large days are split into chunks so all stored messages can be analyzed.
5. The brief and notifications are saved in MongoDB. The email service sends them using SMTP. You can also create a brief manually from the dashboard.

## Before you start

- Node.js 20.19 or newer and npm (Node.js 22 LTS recommended)
- A running MongoDB instance or a MongoDB Atlas connection string
- A WhatsApp account with access to Linked devices
- An OpenAI compatible API key and model for analysis
- SMTP credentials for email delivery
- Optional: a Cloudinary account for media storage

## Setup

From this directory:

```bash
cp -n .env.example .env
npm install
npm run install:all
```

Open `.env` and fill in the values below. An existing `.env` is preserved by the command above.

| Setting | What to enter |
| --- | --- |
| `MONGODB_URI` | Your MongoDB connection string, for example `mongodb://127.0.0.1:27017/whatsapp_daily_digest` |
| `INTERNAL_API_KEY` | A long random secret shared by the backend and email service. Replace `change-me`. You can generate one with `openssl rand -hex 32`. |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Your provider's API base URL, key and supported chat model |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Your SMTP server and connection settings; typically port 587 with `false`, or 465 with `true` |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP login and sender address |
| `NOTIFY_EMAIL` | Recipient for scheduled briefs |
| `DIGEST_TIME`, `TIMEZONE`, `DIGEST_ENABLED` | Daily run time in 24 hour format, IANA timezone and schedule switch |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Optional media storage credentials |

Keep `.env` and the WhatsApp session directory private. The project ignores the default paths in Git. If you change `SESSION_PATH`, make sure the new path is also excluded from version control.

## Run locally

```bash
npm run dev
```

Open **http://localhost:5173**. Select **WhatsApp** or **Connect WhatsApp**, then scan the QR code from WhatsApp → Linked devices → Link a device. The session is saved locally for future restarts. WhatsApp decides how much history is available to linked devices.

Use **Conversations** to search stored messages, **Daily digests** to create or read briefs, and **Settings** to change the schedule and recipient. Manual creation does not send email unless you select the email option. A scheduled run covers messages recorded so far that day; messages received later are included only if you rerun that day manually. Keep the backend running at the scheduled time. Missed runs are not automatically replayed.

The backend listens on `127.0.0.1:4000`, the email service on `127.0.0.1:4001`, and the development dashboard on port 5173. For a built dashboard:

```bash
npm run build --prefix frontend
npm run start --prefix email-service
```

In another terminal, run `npm run start --prefix backend` and open **http://127.0.0.1:4000**.

## Project layout

```text
backend/         WhatsApp connection, MongoDB, LLM and scheduler
email-service/   Local SMTP delivery service
frontend/        React dashboard
.env.example     Configuration template
```

The backend and email service load the root `.env`. Schedule changes made in Settings are stored in MongoDB and take precedence over the initial schedule values in `.env`. Restart the services after editing environment variables.

## Troubleshooting

- **Database offline:** Check that MongoDB is running and the URI is reachable.
- **No QR code:** Check the connection status in the WhatsApp dialog. Reset the session there if it has expired. Reset keeps a backup beside the session directory; remove old backups securely when no longer needed.
- **Digest fails:** Check the LLM key, base URL and model. The provider must support the chat completions endpoint.
- **Email fails:** Check the recipient, SMTP settings and shared internal key. The brief is still saved if delivery fails; create it again with the email option to retry.
- **Media missing:** Check Cloudinary credentials and the history age limit. Some media may no longer be available from WhatsApp.

## Privacy and limitations

This is a local, single-user application. It uses an unofficial WhatsApp Web library; check WhatsApp's terms before linking an account. Message content is sent to your chosen LLM provider when you create a brief, and configured media is uploaded to Cloudinary. Only use services you trust and obtain any required consent. LLM output can miss or misinterpret dates; check the original conversation before acting. Keep the services bound to loopback and do not expose the dashboard to the internet.
