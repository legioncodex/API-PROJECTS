require("dotenv").config();
const express = require("express");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const cloudinary = require("cloudinary").v2;
const nodemailer = require("nodemailer");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const upload = multer({ dest: "uploads/" });
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static("public"));

pool
  .connect()
  .then(() => console.log("Connected to PostgreSQL!"))
  .catch((err) => console.error("Connection error", err.stack));

// const auth = (req, res, next) => {
//   const token = req.headers.authorization;
//   if (!token) return res.status(401).json({ error: "No token" });
//   try {
//     req.user = jwt.verify(token, SECRET);
//     next();
//   } catch {
//     res.status(403).json({ error: "Invalid token" });
//   }
// };

app.post("/register", async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    const hash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      "INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4) RETURNING id, role",
      [name, email, hash, role],
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    if (err.code === "23505") {
      // 23505 is the PostgreSQL code for "Unique Violation"
      return res.status(400).json({ error: "User already exists" });
    }
    res.status(500).json({ error: "Server error during registration" });
  }
});

// app.post("/login", (req, res) => {
//   const { email, password } = req.body;
//   db.get("SELECT * FROM user WHERE email=$1", [email], async (err, user) => {
//     if (!user || !(await bcrypt.compare(password, user.password)))
//       return res.status(401).json({ error: "Invalid creds" });
//     const token = jwt.sign({ userId: user.id }, SECRET);
//     res.json({ token });
//   });
// });

app.get("/jobs", async (req, res) => {
  try {
    const { keyword, location } = req.query;
    let query = "SELECT * FROM jobs WHERE 1=1";
    let params = [];

    if (keyword) {
      params.push(`%${keyword}%`);
      query += ` AND (title ILIKE $${params.length} OR description ILIKE $${params.length})`;
    }
    if (location) {
      params.push(`%${location}%`);
      query += ` AND location ILIKE $${params.length}`;
    }

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/jobs/:id/apply", upload.single("cv"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No CV file uploaded" });
  }
  const jobId = req.params.id;
  const { candidateId } = req.body;

  try {
    const result = await cloudinary.uploader.upload(req.file.path, {
      resource_type: "auto",
    });

    await pool.query(
      "INSERT INTO applications (job_id, candidate_id, cv_url) VALUES ($1, $2, $3)",
      [jobId, candidateId, result.secure_url],
    );

    let transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });

    await transporter
      .sendMail({
        from: `"JobBoard" <${process.env.EMAIL_USER}>`,
        to: process.env.EMAIL_USER,
        subject: "New Application Received!",
        text: `A candidate has applied for your job. View CV here: ${result.secure_url}`,
      })
      .catch((err) =>
        console.log(
          "Email failed to send, but application was saved:",
          err.message,
        ),
      );

    res.json({ message: "Application sent successfully!" });
  } catch (err) {
    console.error("DETAILED ERROR:", err); // ADD THIS LINE
    res.status(500).json({ error: err.message });
  }
});

app.post("/jobs", async (req, res) => {
  try {
    const { title, description, location, salary_range, employer_id } =
      req.body;
    const result = await pool.query(
      "INSERT INTO jobs (title, description, location, salary_range, employer_id) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [title, description, location, salary_range, employer_id],
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create job" });
  }
});

app.listen(port, () => console.log("Job Board running on 3000"));
