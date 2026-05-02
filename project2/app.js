require("dotenv").config();
const express = require("express");
const { Pool } = require("pg");
const axios = require("axios");
const app = express();
const port = process.env.PORT || 3000;
const cors = require("cors");
app.use(cors());

app.use(express.json());
const db = new Pool({ connectionString: process.env.DATABASE_URL });

db.connect()
  .then(() => console.log("Connected to PostgreSQL!"))
  .catch((err) => console.error("Connection error", err.stack));

app.get("/menu", async (req, res) => {
  const { rows } = await db.query("SELECT * FROM menu");
  res.json(rows);
});

app.post("/checkout", async (req, res) => {
  const { email, total } = req.body;

  const order = await db.query(
    "INSERT INTO orders (email, amount) VALUES ($1, $2) RETURNING id",
    [email, total],
  );

  const paystackResponse = await axios.post(
    "https://api.paystack.co/transaction/initialize",
    { email, amount: total * 100 },
    { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } },
  );

  res.json({ url: paystackResponse.data.data.authorization_url });
});

app.listen(port, () => {
  console.log("Server on http://localhost:3000");
});
