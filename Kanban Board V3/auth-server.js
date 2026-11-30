import express from "express";
import cors from "cors";
import Database from "better-sqlite3";
import jwt from "jsonwebtoken";
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const app = express();
const port = Number(process.env.AUTH_PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || "change-this-secret-in-production";
const scrypt = promisify(scryptCallback);

const db = new Database("./kanofbeans.sqlite");
db.pragma("journal_mode = WAL");

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE COLLATE NOCASE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS board_members (
        board_id TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        PRIMARY KEY (board_id, user_id),
        FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS boards (
        board_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (owner_id) REFERENCES users(id)
    );
`);

app.use(cors({ origin: true }));
app.use(express.json());

function createToken(user) {
    return jwt.sign(
        { id: Number(user.id), username: user.username },
        JWT_SECRET,
        { expiresIn: "1d" }
    );
}

async function hashPassword(password) {
    const salt = randomBytes(16).toString("hex");
    const derivedKey = await scrypt(password, salt, 64);
    return `${salt}:${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
    const [salt, keyHex] = storedHash.split(":");

    if (!salt || !keyHex) {
        return false;
    }

    const derivedKey = await scrypt(password, salt, 64);
    const storedKey = Buffer.from(keyHex, "hex");

    return storedKey.length === derivedKey.length &&
        timingSafeEqual(storedKey, derivedKey);
}

function authenticateToken(req, res, next) {
    const header = req.headers.authorization;

    if (!header?.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Authentication required" });
    }

    try {
        req.user = jwt.verify(header.slice(7), JWT_SECRET);
        next();
    } catch {
        res.status(401).json({ error: "Invalid or expired token" });
    }
}

app.post("/register", async (req, res) => {
    try {
        const username = String(req.body.username || "").trim();
        const password = String(req.body.password || "");

        if (username.length < 3) {
            return res.status(400).json({
                error: "Username must contain at least 3 characters"
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                error: "Password must contain at least 6 characters"
            });
        }

        const passwordHash = await hashPassword(password);
        const result = db.prepare(`
            INSERT INTO users (username, password_hash)
            VALUES (?, ?)
        `).run(username, passwordHash);

        const user = { id: result.lastInsertRowid, username };

        res.status(201).json({
            message: "Account created successfully",
            user,
            token: createToken(user)
        });
    } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
            return res.status(409).json({ error: "Username already exists" });
        }

        console.error("Registration error:", error);
        res.status(500).json({ error: "Could not create account" });
    }
});

app.post("/login", async (req, res) => {
    try {
        const username = String(req.body.username || "").trim();
        const password = String(req.body.password || "");

        const user = db.prepare(`
            SELECT id, username, password_hash
            FROM users
            WHERE username = ?
        `).get(username);

        if (!user || !(await verifyPassword(password, user.password_hash))) {
            return res.status(401).json({ error: "Invalid username or password" });
        }

        const publicUser = { id: user.id, username: user.username };
        res.json({
            message: "Login successful",
            user: publicUser,
            token: createToken(publicUser)
        });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ error: "Could not log in" });
    }
});

app.get("/me", authenticateToken, (req, res) => {
    res.json({ user: req.user });
});

app.post("/boards", authenticateToken, (req, res) => {
    const boardId = String(req.body.boardId || "").trim();
    const name = String(req.body.name || "Kanban Board").trim();

    if (!boardId) {
        return res.status(400).json({ error: "Board ID is required" });
    }

    db.prepare(`
        INSERT OR IGNORE INTO boards (board_id, name, owner_id)
        VALUES (?, ?, ?)
    `).run(boardId, name || "Kanban Board", Number(req.user.id));

    db.prepare(`
        INSERT OR IGNORE INTO board_members (board_id, user_id, role)
        VALUES (?, ?, 'owner')
    `).run(boardId, Number(req.user.id));

    res.status(201).json({ message: "Board created", boardId });
});
// Added in owner name so we know who owns a board 
app.get("/boards", authenticateToken, (req, res) => {
    const boards = db.prepare(`
        SELECT b.board_id AS boardId, b.name, bm.role , u.username AS ownerName
        FROM boards b
        INNER JOIN board_members bm ON bm.board_id = b.board_id
        INNER JOIN users u ON u.id = b.owner_id 
        WHERE bm.user_id = ?
        ORDER BY b.created_at ASC
    `).all(Number(req.user.id));

    res.json({ boards });
});

app.post("/boards/:boardId/share", authenticateToken, (req, res) => {
    const boardId = req.params.boardId;
    const username = String(req.body.username || "").trim();

    const owner = db.prepare(`
        SELECT role FROM board_members
        WHERE board_id = ? AND user_id = ?
    `).get(boardId, Number(req.user.id));

    if (!owner || owner.role !== "owner") {
        return res.status(403).json({
            error: "Only the board owner can share this board"
        });
    }

    const targetUser = db.prepare(
        "SELECT id, username FROM users WHERE username = ?"
    ).get(username);

    if (!targetUser) {
        return res.status(404).json({ error: "User not found" });
    }

    db.prepare(`
        INSERT OR IGNORE INTO board_members (board_id, user_id, role)
        VALUES (?, ?, 'member')
    `).run(boardId, targetUser.id);

    res.json({ message: `Board shared with ${targetUser.username}` });
});

// Deletes the board if ownder, removes if memeber 
// owner deletes access for everyone 
// member just removes yourself from the boards , everyone else can still see the board if it in 
app.delete("/boards/:boardId", authenticateToken, (req,res) => {
    const boardId = req.params.boardId;
    const userId = Number(req.user.id);

    const membership = db.prepare(` SELECT role FROM board_members WHERE board_id = ? AND user_id = ? `).get(boardId, userId);

    // owner deleting everything 
   if(membership.role === "owner"){
    db.prepare("DELETE FROM board_members WHERE board_id = ?").run(boardId);
    db.prepare("DELETE FROM boards WHERE board_id = ?").run(boardId);


    try{
        db.prepare("DELETE FROM documents WHERE name = ?").run(`kanban-board-${boardId}`);
    }catch{
        }
    return res.json({message: "Board deleted"});
   }
   // member removing self
   db.prepare(` DELETE FROM board_members WHERE board_id = ? AND user_id = ?`).run(boardId, userId);

   res.json({message: "Board removed from your boards"});
});



app.get("/boards/:boardId/access", authenticateToken, (req, res) => {
    const membership = db.prepare(`
        SELECT role FROM board_members
        WHERE board_id = ? AND user_id = ?
    `).get(req.params.boardId, Number(req.user.id));

    res.json({
        allowed: Boolean(membership),
        role: membership?.role || null
    });
});

app.listen(port, "0.0.0.0", () => {
    console.log(`Authentication server listening on 0.0.0.0:${port}`);
});
