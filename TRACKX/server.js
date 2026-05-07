const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { URL } = require("node:url");
const { DatabaseSync } = require("node:sqlite");

const DEFAULT_PORT = Number(process.env.PORT) || 3100;
const ROOT_DIR = __dirname;
const DB_DIR = path.join(ROOT_DIR, "data");
const DB_PATH = path.join(DB_DIR, "trackx.db");

fs.mkdirSync(DB_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
initializeDatabase();
seedDatabase();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host}`);

    if (requestUrl.pathname.startsWith("/api/")) {
      await handleApi(req, res, requestUrl);
      return;
    }

    serveStaticFile(res, requestUrl.pathname);
  } catch (error) {
    sendJson(res, 500, { error: "Internal server error", detail: error.message });
  }
});
startServer(DEFAULT_PORT);

async function handleApi(req, res, requestUrl) {
  if (req.method === "GET" && requestUrl.pathname === "/api/health") {
    sendJson(res, 200, { status: "ok" });
    return;
  }

  if (req.method === "GET" && requestUrl.pathname === "/api/bootstrap") {
    const userId = Number(requestUrl.searchParams.get("userId"));
    if (!userId) {
      sendJson(res, 400, { error: "Missing userId" });
      return;
    }

    const user = getUserById(userId);
    if (!user) {
      sendJson(res, 404, { error: "User not found" });
      return;
    }

    sendJson(res, 200, {
      user,
      transactions: getTransactionsByUserId(userId),
      notifications: getNotificationsByUserId(userId)
    });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/login") {
    const body = await readJsonBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const row = db
      .prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?")
      .get(email);

    if (!row || !verifyPassword(password, row.password_hash)) {
      sendJson(res, 401, { error: "Invalid email or password" });
      return;
    }

    addNotification(row.id, "Login successful", "You signed in to your TrackX dashboard.");
    sendJson(res, 200, {
      user: { id: row.id, name: row.name, email: row.email },
      transactions: getTransactionsByUserId(row.id),
      notifications: getNotificationsByUserId(row.id)
    });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/signup") {
    const body = await readJsonBody(req);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (name.length < 3 || !isValidEmail(email) || password.length < 6) {
      sendJson(res, 400, { error: "Invalid signup data" });
      return;
    }

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      sendJson(res, 409, { error: "User already exists" });
      return;
    }

    const info = db
      .prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)")
      .run(name, email, hashPassword(password));

    const userId = Number(info.lastInsertRowid);
    addNotification(userId, "Welcome to TrackX", "Your account has been created successfully.");
    sendJson(res, 201, {
      user: { id: userId, name, email },
      transactions: [],
      notifications: getNotificationsByUserId(userId)
    });
    return;
  }

  if (req.method === "POST" && requestUrl.pathname === "/api/transactions") {
    const body = await readJsonBody(req);
    const userId = Number(body.userId);
    const title = String(body.title || "").trim();
    const amount = Number(body.amount);
    const type = String(body.type || "");
    const category = String(body.category || "");
    const date = String(body.date || "");
    const method = String(body.method || "");
    const status = String(body.status || "");

    if (!userId || !title || !amount || amount <= 0 || !date) {
      sendJson(res, 400, { error: "Invalid transaction data" });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO transactions
          (user_id, title, amount, type, category, entry_date, payment_method, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, title, amount, type, category, date, method, status);

    addNotification(userId, "New transaction added", `${title} was saved successfully.`);
    sendJson(res, 201, {
      transaction: getTransactionById(Number(info.lastInsertRowid))
    });
    return;
  }

  if (req.method === "DELETE" && requestUrl.pathname.startsWith("/api/transactions/")) {
    const userId = Number(requestUrl.searchParams.get("userId"));
    const transactionId = Number(requestUrl.pathname.split("/").pop());

    if (!userId || !transactionId) {
      sendJson(res, 400, { error: "Missing identifiers" });
      return;
    }

    const existing = db
      .prepare("SELECT id, title FROM transactions WHERE id = ? AND user_id = ?")
      .get(transactionId, userId);

    if (!existing) {
      sendJson(res, 404, { error: "Transaction not found" });
      return;
    }

    db.prepare("DELETE FROM transactions WHERE id = ? AND user_id = ?").run(transactionId, userId);
    addNotification(userId, "Transaction removed", `${existing.title} was deleted.`);
    sendJson(res, 200, { success: true });
    return;
  }

  sendJson(res, 404, { error: "Route not found" });
}

function serveStaticFile(res, pathname) {
  let filePath = pathname === "/" ? path.join(ROOT_DIR, "index.html") : path.join(ROOT_DIR, pathname);

  if (!filePath.startsWith(ROOT_DIR)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(ROOT_DIR, "index.html");
  }

  const extension = path.extname(filePath).toLowerCase();
  const contentType = mimeTypes[extension] || "application/octet-stream";
  const content = fs.readFileSync(filePath);
  res.writeHead(200, { "Content-Type": contentType });
  res.end(content);
}

function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);
}

function seedDatabase() {
  const userCount = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
  if (userCount > 0) {
    return;
  }

  const userInfo = db
    .prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)")
    .run("Alex Morgan", "alex@example.com", hashPassword("Password123"));

  const userId = Number(userInfo.lastInsertRowid);
  const transactions = [
    ["Client Invoice - Phase 1", 5200, "income", "Client Payment", "2026-01-12", "Bank Transfer", "Success"],
    ["Team Payroll", 1900, "expense", "Payroll", "2026-02-03", "Bank Transfer", "Success"],
    ["Marketing Campaign", 850, "expense", "Marketing", "2026-02-18", "Card Transfer", "Success"],
    ["SaaS Subscription", 240, "expense", "Software", "2026-03-10", "Wallet Transfer", "Failed"],
    ["Retainer Payment", 4100, "income", "Client Payment", "2026-03-22", "Card Transfer", "Success"],
    ["Office Supplies", 320, "expense", "Operations", "2026-04-02", "Wallet Transfer", "Success"]
  ];

  const insertTransaction = db.prepare(
    `INSERT INTO transactions
      (user_id, title, amount, type, category, entry_date, payment_method, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  transactions.forEach((entry) => {
    insertTransaction.run(userId, ...entry);
  });

  addNotification(userId, "Welcome to TrackX", "Your dashboard is ready with demo financial data.");
  addNotification(userId, "Monthly review", "Income and expense charts were refreshed successfully.");
}

function getUserById(userId) {
  return db.prepare("SELECT id, name, email FROM users WHERE id = ?").get(userId) || null;
}

function getTransactionsByUserId(userId) {
  return db
    .prepare(
      `SELECT id, title, amount, type, category,
              entry_date AS date, payment_method AS method, status
       FROM transactions
       WHERE user_id = ?
       ORDER BY entry_date DESC, id DESC`
    )
    .all(userId);
}

function getTransactionById(transactionId) {
  return db
    .prepare(
      `SELECT id, user_id AS userId, title, amount, type, category,
              entry_date AS date, payment_method AS method, status
       FROM transactions
       WHERE id = ?`
    )
    .get(transactionId);
}

function getNotificationsByUserId(userId) {
  return db
    .prepare(
      `SELECT id, title, message, created_at AS createdAt
       FROM notifications
       WHERE user_id = ?
       ORDER BY datetime(created_at) DESC, id DESC
       LIMIT 12`
    )
    .all(userId);
}

function addNotification(userId, title, message) {
  db.prepare("INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)").run(
    userId,
    title,
    message
  );
}

function hashPassword(password) {
  return crypto.scryptSync(password, "trackx-salt", 64).toString("hex");
}

function verifyPassword(password, hash) {
  return hashPassword(password) === hash;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8"
  });
  res.end(text);
}

function startServer(port) {
  server.once("error", (error) => {
    if (error.code === "EADDRINUSE") {
      const nextPort = port + 1;
      console.warn(`Port ${port} is busy. Trying http://localhost:${nextPort} instead...`);
      startServer(nextPort);
      return;
    }

    throw error;
  });

  server.listen(port, () => {
    console.log(`TrackX running at http://localhost:${port}`);
  });
}
