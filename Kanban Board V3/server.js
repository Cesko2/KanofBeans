import { Server } from "@hocuspocus/server";
import { SQLite } from "@hocuspocus/extension-sqlite";
import Database from "better-sqlite3";
import jwt from "jsonwebtoken";

const port = Number(process.env.PORT || 1234);
const JWT_SECRET = process.env.JWT_SECRET || "change-this-secret-in-production";
const db = new Database("./kanofbeans.sqlite");

db.exec(`
  CREATE TABLE IF NOT EXISTS board_members (
    board_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    PRIMARY KEY (board_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS boards (
    board_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

const server = new Server({
  port,
  address: "0.0.0.0",

  debounce: 2000,

  maxDebounce: 10000,

  extensions: [
    new SQLite({
      database: "./kanofbeans.sqlite"
    })
  ],

  async onAuthenticate({ token, documentName }) {
    if (!token) {
      throw new Error("Authentication required");
    }

    let user;

    try {
      user = jwt.verify(token, JWT_SECRET);
    } catch {
      throw new Error("Invalid or expired token");
    }

    const userId = Number(user.id);
    const registryRoom = `kanban-board-registry-${userId}`;

    if (documentName === registryRoom) {
      return { user };
    }

    const boardPrefix = "kanban-board-";

    if (!documentName.startsWith(boardPrefix)) {
      throw new Error("Invalid document");
    }

    const boardId = documentName.slice(boardPrefix.length);
    const membership = db.prepare(`
      SELECT user_id
      FROM board_members
      WHERE board_id = ? AND user_id = ?
    `).get(boardId, userId);

    if (!membership) {
      throw new Error("You do not have access to this board");
    }

    return { user };
  },

  async onConnect({ documentName }) {
    console.log(`Client connected to: ${documentName}`);
  },

  async onDisconnect({ documentName }) {
    console.log(`Client disconnected from: ${documentName}`);
  },

  async onChange({ documentName }) {
    console.log(`Document changed: ${documentName}`);
  }
});

server.listen();
console.log(`Hocuspocus listening on 0.0.0.0:${port}`);

async function shutdown(signal) {
  console.log(`${signal} received; shutting down`);
  await server.destroy();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
