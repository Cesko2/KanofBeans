# KanofBeans

KanofBeans is a real-time collaborative Kanban board with user accounts,
private board lists, and board sharing.

## Install

```bash
npm install
```

If npm reports that native install scripts are blocked, approve the SQLite
dependency and rebuild it:

```bash
npm install-scripts approve better-sqlite3
npm rebuild better-sqlite3 --foreground-scripts
```

## Run

Run each command from this project folder in a separate terminal. Use the same
JWT secret for the authentication and real-time servers:

```bash
JWT_SECRET="my-kanban-secret" npm run auth
```

```bash
JWT_SECRET="my-kanban-secret" npm run server
```

```bash
npm run dev -- --host 0.0.0.0
```

Open the Vite address shown in the terminal. On another device connected to the
same network, use the host computer's network address, for example:

```text
http://192.168.0.15:5173
```

The host firewall must allow ports `3000`, `5173`, and `1234`.

## Accounts and sharing

Create an account from the login page. Each account has its own board list.
Open a board and select **Share Board** to share it with another registered
username. Both users then connect to the same Yjs document, so edits remain
real-time and collaborative.
