# Mothbot Project

Mothbot is a Discord bot designed to support the Temple of Chrysalis community. It provides features such as activity tracking, user consent management, and integration with external APIs. The project consists of two main components: the **Bot** and the **Backend**, each with its own responsibilities and architecture.

---

## Table of Contents

- [Mothbot Project](#mothbot-project)
  - [Table of Contents](#table-of-contents)
  - [Introduction](#introduction)
  - [Features](#features)
    - [General Features](#general-features)
  - [Bot Overview](#bot-overview)
    - [Bot Features](#bot-features)
    - [Bot Project Structure](#bot-project-structure)
    - [Bot Setup and Installation](#bot-setup-and-installation)
    - [Bot Commands](#bot-commands)
  - [Backend Overview](#backend-overview)
    - [Backend Features](#backend-features)
    - [Backend Project Structure](#backend-project-structure)
    - [Backend Setup and Installation](#backend-setup-and-installation)
    - [Backend API Endpoints](#backend-api-endpoints)
  - [Environment Variables](#environment-variables)
    - [Bot `.env` File](#bot-env-file)
    - [Backend `.env` File](#backend-env-file)
  - [Development Guidelines](#development-guidelines)
  - [Troubleshooting](#troubleshooting)
    - [Common Issues](#common-issues)
  - [Contributing](#contributing)
  - [License](#license)

---

## Introduction

Mothbot is a modular project designed to enhance the Discord experience for the Temple of Chrysalis community. It consists of:
- **Bot**: A Discord bot that interacts with users, processes commands, and communicates with the backend.
- **Backend**: A REST API that handles data storage, processing, and secure communication with the bot.

The project is built with scalability and maintainability in mind, using modern technologies such as Node.js, MongoDB, and Discord.js.

---

## Features

### General Features
- User activity tracking and statistics.
- User consent management for data collection.
- AI Horde integration for generating AI-based responses.
- Feedback and bug reporting system integrated with GitHub.
- Secure communication between the bot and backend using HMAC authentication.

---

## Bot Overview

The **Bot** is the user-facing component of the project. It interacts with users through Discord's slash commands and processes events such as messages and reactions.

### Bot Features
- **Slash Commands**: Provides an intuitive way for users to interact with the bot.
- **Activity Tracking**: Tracks user activity (e.g., messages sent) and sends data to the backend.
- **AI Horde Integration**: Generates AI-based responses for user queries.
- **Feedback System**: Allows users to submit feedback or bug reports directly to GitHub.
- **Scheduled Tasks**: Runs periodic tasks such as daily statistics updates.
- **Website Monitoring**: Watches a configured website and reports downtime/recovery to a Discord channel without repeated spam.
- **Logging**: Logs all interactions for debugging and auditing purposes.

### Bot Project Structure
```
bot/
├── .env.production          # Environment variables for production
├── .env.development         # Environment variables for development
├── bot.js                   # Main bot entry point
├── config.js                # Configuration loader
├── logger.js                # Logging utility
├── register-commands.js     # Command registration script
├── admin/                   # Admin tools
├── commands/                # Slash commands
├── cronjobs/                # Scheduled tasks
├── events/                  # Event handlers
├── logs/                    # Log files
└── utils/                   # Utility functions
```

### Bot Setup and Installation
1. **Navigate to the Bot Directory**:
   ```bash
   cd bot
   ```

2. **Install Dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   - Copy `sample.env` to `.env.development` and/or `.env.production`
   - Fill in the required values (see [Environment Variables](#environment-variables)).

4. **Register Commands**:
   ```bash
   npm run register-commands
   ```

5. **Start the Bot**:
   ```bash
   npm run start:dev
   or
   npm run start:prod
   ```

### Bot Commands

| Command            | Description                                         |
|--------------------|-----------------------------------------------------|
| `/help`            | Provides help and useful links.                     |
| `/opt-in`          | Allows users to opt-in to data collection.          |
| `/opt-out`         | Allows users to opt-out of data collection.         |
| `/useractivity`    | Fetches activity stats for a user.                  |
| `/general-stats`   | Fetches general statistics for a date range.        |
| `/feedback`        | Submits feedback or bug reports to GitHub.          |
| `/search_articles` | Searches for articles on the Temple's website.      |

---

## Backend Overview

The **Backend** is the data processing and storage component of the project. It provides a REST API for managing user statistics, consent, and general stats.

### Backend Features
- **REST API**: Exposes endpoints for managing user data and statistics.
- **MongoDB Integration**: Stores user activity, consent, and general statistics.
- **HMAC Authentication**: Secures communication with the bot.
- **Daily Active User Tracking**: Calculates and stores daily active user statistics.
- **Scalable Architecture**: Designed to handle large-scale data processing.

### Backend Project Structure

```
backend/
├── .env.production          # Environment variables for development
├── .env.development         # Environment variables for development
├── dbConnection.js          # MongoDB connection setup
├── package.json             # Backend dependencies and scripts
├── sample.env               # Sample environment variables
├── server.js                # Main backend entry point
├── controllers/             # API controllers
├── middleware/              # Middleware for authentication
├── models/                  # MongoDB schemas
├── public/                  # Static files
└── routes/                  # API routes
```

### Backend Setup and Installation

1. **Navigate to the Backend Directory**:
   ```bash
   cd backend
   ```

2. **Install Dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   - Copy `sample.env` to `.env.development` and/or `.env.production`
   - Fill in the required values (see [Environment Variables](#environment-variables)).

4. **Start the Backend**:
   ```bash
   npm run start:dev
   or
   npm run start:prod
   ```

### Backend API Endpoints

| Endpoint                       | Method | Description                                             |
|--------------------------------|--------|---------------------------------------------------------|
| `/user-stats/add`              | POST   | Adds or updates user statistics.                        |
| `/user-stats/process-messages` | POST   | Processes bulk user messages.                           |
| `/user-stats/delete-user/:id`  | DELETE | Deletes all data for a specific user.                   |
| `/user-stats/stats`            | GET    | Fetches all data by given range for a specific user.    |
| `/user-stats/top-channel`      | GET    | Fetches user specific top channels and messagecount     |
| `/user-consent`                | POST   | Creates or updates user consent.                        |
| `/user-consent/:userId`        | GET    | Retrieves user consent status.                          |
| `/general-stats/add`           | POST   | Adds or updates general statistics.                     |
| `/general-stats/active-users`  | GET    | Fetches daily active user stats.                        |
| `/general-stats/active-users`  | POST   | Saves daily active user count.                          |

---

## Environment Variables

### Bot `.env` File
| Variable              | Description                                      |
|-----------------------|--------------------------------------------------|
| `APP_TOKEN`           | Discord bot token.                               |
| `CLIENT_ID`           | Discord bot client ID.                           |
| `GUILD_ID`            | Discord server (guild) ID.                       |
| `API_URL`             | Backend API base URL.                            |
| `BOT_SECRET`          | Secret key for HMAC authentication.              |
| `HORDE_API_KEY`       | API key for AI Horde integration.                |
| `HORDE_ENABLED`       | Enable/disable AI Horde responses (`true/false`).|
| `GITHUB_TOKEN`        | GitHub token for issue creation.                 |
| `GITHUB_REPO`         | GitHub repository for issue tracking.            |
| `TIME_ZONE`           | Server timezone (e.g., `Europe/Helsinki`).       |
| `WEBSITE_MONITOR_ENABLED` | Enable/disable website monitoring (`true/false`). |
| `WEBSITE_MONITOR_URL` | Website URL to monitor.                          |
| `WEBSITE_MONITOR_NAME` | Display name for monitor alerts.                |
| `WEBSITE_MONITOR_CHANNEL_ID` | Discord channel ID for monitor alerts.    |
| `WEBSITE_MONITOR_INTERVAL_SECONDS` | Check interval in seconds, minimum 10. |
| `WEBSITE_MONITOR_TIMEOUT_MS` | Request timeout in milliseconds, minimum 1000. |
| `WEBSITE_MONITOR_FAILURE_THRESHOLD` | Consecutive failed checks required before sending a down alert, minimum 1. |

### Backend `.env` File
| Variable              | Description                                      |
|-----------------------|--------------------------------------------------|
| `SERVER_HOST`         | Hostname for the backend server.                 |
| `SERVER_PORT`         | Port for the backend server.                     |
| `DB_HOST`             | MongoDB hostname.                                |
| `DB_PORT`             | MongoDB port.                                    |
| `DB_NAME`             | MongoDB database name.                           |
| `DB_USER`             | MongoDB username.                                |
| `DB_PWD`              | MongoDB password.                                |
| `SECRET_KEY`          | Secret key for HMAC authentication.              |

---

## Development Guidelines

1. **Code Style**: Follow consistent formatting and naming conventions.
2. **Testing**: Test all changes locally before committing.
3. **Logging**: Use the provided logger for debugging and tracking.
4. **Environment**: Use `.env.development` for local development and `.env.production` for production.
5. **Documentation**: Document all new features and changes in the `readme.md`.

---

## Troubleshooting

### Common Issues
1. **Bot Not Responding**:
   - Ensure the bot token in `.env` is correct.
   - Check if the bot is added to the Discord server.

2. **Backend Not Connecting to MongoDB**:
   - Verify MongoDB credentials in `.env`.
   - Ensure MongoDB is running and accessible.

3. **HMAC Authentication Errors**:
   - Ensure the `BOT_SECRET` in the bot and `SECRET_KEY` in the backend match.

4. **Command Registration Fails**:
   - Run `npm run register-commands` in the `bot/` directory to register commands.

---

## Contributing

Contributions are welcome! Please follow these steps:
1. Fork the repository.
2. Create a new branch for your feature or bug fix.
3. Submit a pull request with a detailed description.

---

## License

This project is licensed under the ISC License. See the `LICENSE` file for details.


## Scheduled Messages Admin Panel

The scheduled-message GUI is available in both development and production at `/admin/scheduled-messages/`.
Unauthenticated visitors are redirected to `/admin/login`.

The Templates view manages reusable, server-specific message content. An optional default channel can be stored with a template. Using a template copies its content into a new scheduled message; later template edits never change existing schedules. Templates are archived instead of deleted, and concurrent edits are protected with document versions. Template changes and usage are recorded in the `adminauditlogs` MongoDB collection.

Create or update an admin user interactively from `backend/`:

    npm run admin:create -- username "Display Name"

For production:

    npm run admin:create:prod -- username "Display Name"

The command asks for the password without echoing it. Passwords must contain at least 12 characters.
Updating an existing username changes its password and revokes all active sessions.

Production requires HTTPS because the session cookie is Secure, HttpOnly, and SameSite=Strict.
When Express runs behind one trusted HTTPS reverse proxy, set `TRUST_PROXY=1`.

Optional backend environment settings:

    ADMIN_SESSION_HOURS=12
    TRUST_PROXY=1

The GUI uses server-side MongoDB sessions and CSRF protection. Bot-to-API traffic continues to use
the separate HMAC-protected `/scheduled-messages` API. Never expose `SECRET_KEY`, `BOT_SECRET`, an
admin password, or a session token in browser configuration.

Disable an administrator and revoke all active sessions:

    npm run admin:disable -- username

For production:

    npm run admin:disable:prod -- username

Running the create command again reactivates a disabled account and sets a new password.

## Node runtime and backend HTTP tests

The project uses Node.js 26 LTS, pinned in `.nvmrc`. Run `nvm install` and
`nvm use` from the repository root, then install the locked dependencies with
`npm --prefix backend ci` and `npm --prefix bot ci`.

Run the backend regression suite with:

```bash
npm --prefix backend test
```

The Express 5 backend separates `createApp()` in `backend/app.js` from process
startup in `backend/server.js`. Importing either module does not load environment
files, connect to MongoDB, or open a listening socket. Startup explicitly loads
the backend's environment file, connects to MongoDB, and only then starts HTTP.
Database or listening failures exit with a nonzero status; a port conflict no
longer produces a successful startup message. The admin CLI uses the same explicit
environment and database initialization.

JSON-consuming API routes reject missing, non-object, or unsupported bodies with
HTTP 400. Malformed JSON returns 400, bodies over 100kb return 413, and unsupported
encodings return 415. HMAC verification still uses the original UTF-8 request
bytes and the existing `{}` convention for bodyless requests. Authentication and
CSRF checks run before route-level body validation. The claim, failed-delivery,
and template-duplication actions still permit an omitted body for their defaults;
logout remains bodyless.

HTTP tests exercise the real Express routes, HMAC signatures, login/password
verification, sessions, CSRF, scheduling, flat query parameters, production cookie
flags, public assets, and startup failures. Model operations are stubbed at the
MongoDB boundary, so the suite needs no running database and sends no Discord
requests. A live MongoDB/Discord smoke test remains part of staging deployment.

Environment files are not tracked. Configure `backend/.env.development` or
`backend/.env.production` and the matching bot environment before starting the
services. Use separate ports when running multiple backend instances.

## Mongoose and database integration tests

The backend uses Mongoose 9 with the MongoDB Node.js driver 7 dependency. The
application schemas and collection names are unchanged by this upgrade.
Queries that need the updated document use `returnDocument: 'after'`, replacing
the deprecated `new: true` option described in the
[Mongoose 9 migration guide](https://mongoosejs.com/docs/migrating_to_9.html).

Run the database integration suite separately from the database-free HTTP tests:

```bash
npm --prefix backend run test:integration
```

This command requires a locally installed MongoDB Server executable (`mongod`)
compatible with Mongoose 9; MongoDB 8.x is supported. If the executable is not on
`PATH`, set `MONGOD_BINARY` to its path, for example:

```bash
MONGOD_BINARY=/usr/bin/mongod npm --prefix backend run test:integration
```

Each run starts a fresh MongoDB process bound to `127.0.0.1` on a temporary port,
with a new data directory in the operating system's temporary directory. It
creates temporary SCRAM credentials and connects through the backend's real
`connectDatabase()` function. The tests do not load application environment
files or connect to existing application databases. They stop their MongoDB
process and remove its temporary data directory on completion. No Discord
requests are sent.

The suite exercises the real Express routes and MongoDB operations: consent and
statistics upserts, native-driver bulk writes and aggregations, nested directory
validation, admin sessions and user population, password changes and logout,
template editing and optimistic concurrency, audit records, simultaneous message
claims, stale-claim recovery, retries, delivery acknowledgement, and recurrence
and template snapshots. Keep the existing HTTP tests in the validation workflow
as well: `npm --prefix backend test`.

## Admin scheduling browser tests

The scheduling form only validates controls in the active message/template,
embed, and recurrence sections. Hidden sections keep their draft values but
their controls are disabled until that section is used again. Validation errors
are shown in the form, and invalid fields inside collapsed details are revealed.
Date and time selection uses a dialog with explicit OK and Cancel actions; OK
confirms the local time without submitting the message. Scheduling requires a
future time.

Run the Chromium regression suite after installing backend development dependencies:

```bash
cd backend
npx playwright install chromium
npm run test:browser
```

On Linux, Chromium also needs its system libraries; Playwright provides
`npx playwright install --with-deps chromium` to install those when needed.
The tests serve the actual admin HTML, CSS, and JavaScript locally and intercept
API calls with test responses. They do not use admin credentials, MongoDB, or
Discord. Coverage includes fresh-page submission without Reset, hidden-field
validation, message/template modes, recovery after validation and server errors,
and date/time confirmation, cancellation, keyboard use, and mobile layout.
