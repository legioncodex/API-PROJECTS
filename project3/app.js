require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const axios = require("axios");
const cron = require("node-cron");
const twilio = require("twilio")(
  process.env.TWILIO_SID,
  process.env.TWILIO_TOKEN,
);

const app = express();
app.use(express.json());
app.use(express.static("public"));

const weatherSchema = new mongoose.Schema({
  city: { type: String, unique: true, lowercase: true },
  data: Object,
  creadedAt: {
    type: Date,
    default: Date.now,
    expires: 900,
  },
});

const subSchema = new mongoose.Schema({
  phone: String,
  city: String,
});

const Weather = mongoose.model("Weather", weatherSchema);
const Subscription = mongoose.model("Subscription", subSchema);

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Ready"))
  .catch((err) => console.error("MongoDB Connection Error: ", err.message));

app.get("/weather/:city", async (req, res) => {
  const city = req.params.city.toLowerCase();
  try {
    const cached = await Weather.findOne({ city });
    if (cached) {
      return res.json({ source: "database", ...cached.data });
    }

    const url = `https://api.openweathermap.org/data/2.5/weather?q=${city}&units=metric&appid=${process.env.WEATHER_KEY}`;
    const response = await axios.get(url);

    await Weather.create({ city, data: response.data });
    res.json({ source: "api", ...response.data });
  } catch (error) {
    console.error(error);
    res.status(404).json({ error: "City not found" });
  }
});

app.post("/alerts", async (req, res) => {
  const { phone, city } = req.body;
  await Subscription.create({ phone, city });
  res.json({ message: "Subscribed to daily alerts!" });
});

cron.schedule("0 7 * * *", async () => {
  const subs = await Subscription.find();
  for (let s of subs) {
    try {
      const url = `https://api.openweathermap.org/data/2.5/weather?q=${s.city}&units=metric&appid=${process.env.WEATHER_KEY}`;
      const res = await axios.get(url);
      const temp = res.data.main.temp;

      await twilio.messages.create({
        body: `SkyCast: Good morning! Current temp in ${s.city} is ${temp}°C.`,
        from: process.env.TWILIO_PHONE,
        to: s.phone,
      });
    } catch (e) {
      console.log("SMS failed for", s.phone);
    }
  }
});

app.listen(3000, () => console.log("Weather backend active on 3000"));
