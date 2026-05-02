const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cors = require("cors");
const axios = require("axios");

const app = express();
const db = new sqlite3.Database("./finance.db");
const SECRET = "secret_key";
const OPEN_EXCHANGE_KEY = "API_KEY";

app.use(cors());
app.use(express.json());
// app.use(express.static("public"));

db.serialize(() => {
  db.run(
    `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE,password TEXT)`,
  );
  db.run(
    `CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY AUTOINCREMENT,userId INTEGER,type TEXT,amount REAL, category TEXT,date TEXT, currency TEXT)`,
  );
});

const auth = (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "No token" });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(403).json({ error: "Invalid token" });
  }
};

app.post("/register", async (req, res) => {
  const { email, password } = req.body;
  const hash = await bcrypt.hash(password, 10);
  db.run(
    "INSERT INTO users (email,password) VALUES (?,?)",
    [email, hash],
    function (err) {
      if (err) return res.status(400).json({ error: "User already exists" });
      const token = jwt.sign({ userId: this.lastID }, SECRET);
      res.json({ token });
    },
  );
});

app.post("/login", (req, res) => {
  const { email, password } = req.body;
  db.get("SELECT * FROM users WHERE email=?", [email], async (err, user) => {
    if (!user || !(await bcrypt.compare(password, user.password)))
      return res.status(401).json({ error: "Invalid creds" });
    const token = jwt.sign({ userId: user.id }, SECRET);
    res.json({ token });
  });
});

app.post("/transactions", auth, async (req, res) => {
  let { type, amount, category, date, currency } = req.body;

  if (currency === "USD") {
    try {
      const response = await fetch(
        `https://openexchangerates.org/api/latest.json?app_id=${OPEN_EXCHANGE_KEY}`,
      );
      const data = await response.json();
      const rate = data.rates.NGN;
      amount = amount * rate;
    } catch {
      console.log("Exchange API failed, using default rate");
      amount *= 1600;
    }
  }

  db.run(
    "INSERT INTO transactions (userId,type,amount,category, date, currency) VALUES (?, ?, ?, ?, ?, 'NGN')",
    [req.user.userId, type, amount, category, date],
    () => {
      res.json({ success: true });
    },
  );
});

app.get("/transactions", auth, (req, res) => {
  const category = req.query.category;
  let query = `SELECT * FROM transactions WHERE userId = ? `;
  let params = [req.user.userId];

  if (category) {
    query += ` AND category = ? `;
    params.push(category);
  }
  query += " ORDER BY date DESC";

  db.all(query, params, (err, rows) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ error: "Database error" });
    }
    res.json(rows);
  });
});

app.delete("/transactions/:id", auth, (req, res) => {
  db.run(
    "DELETE FROM transactions WHERE id = ? AND userId = ?",
    [req.params.id, req.user.userId],
    (err) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: "Deleted" });
    },
  );
});

app.get("/summary", auth, (req, res) => {
  const month = req.query.month;
  db.all(
    `SELECT type, category, amount FROM transactions WHERE userId = ? AND date LIKE ?`,
    [req.user.userId, `${month}%`],
    (err, rows) => {
      let income = 0,
        expense = 0,
        cats = {};
      rows.forEach((r) => {
        if (r.type === "income") income += r.amount;
        else {
          expense += r.amount;
          cats[r.category] = (cats[r.category] || 0) + r.amount;
        }
      });
      res.json({
        income,
        expense,
        balance: income - expense,
        topCategories: cats,
      });
    },
  );
});

app.post("/webhook/paystack", (req, res) => {
  const event = req.body;
  if (event.event === "charge.success") {
    console.log("Auto-logging Paystack payment of:", event.data.amount / 100);
  }
  res.sendStatus(200);
});

app.listen(3000, () => {
  console.log("Server: http://localhost:3000");
});
