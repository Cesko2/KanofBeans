import { Server } from "@hocuspocus/server";
import { SQLite } from "@hocuspocus/extension-sqlite";

const port = Number(process.env.PORT || 1234);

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

  async onConnect({ documentName }) {
    console.log(`Client connected to : ${documentName}`);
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
  console.log(`${signal} recieved; shutting down`);
  await server.destroy();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
