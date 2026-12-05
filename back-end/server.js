require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const session = require("express-session");
const passport = require("passport");
const path = require("path");
const fs = require("fs");

const productRoutes = require("./routes/products");
const authRoutes = require("./routes/auth");
const orderRoutes = require("./routes/orders");
const adminRoutes = require("./routes/admin");
const upload = require("./middleware/upload");

const app = express();

const PORT = process.env.PORT || 5000;

// =======================
// Middlewares
// =======================
const configuredOrigins = (process.env.FRONTEND_URLS || process.env.FRONTEND_URL || "https://ms-computer-g5rs4rz8n-omarmohammed745i-boop.vercel.app")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);

app.use(cors({
    origin(origin, callback) {
        if (!origin || configuredOrigins.includes(origin) || process.env.NODE_ENV !== "production") {
            return callback(null, true);
        }
        return callback(new Error("Origin not allowed"));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept']
}));

app.use(express.json({
    limit: "50mb"
}));

app.use(express.urlencoded({
    extended: true
}));

// ✅ Session (محتاجينه لـ Passport)
app.use(session({
    secret: process.env.JWT_SECRET || "MSCOMPUTER_SECRET",
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
    }
}));

// ✅ Passport
app.use(passport.initialize());
app.use(passport.session());

const uploadsDirectory = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDirectory)) {
    fs.mkdirSync(uploadsDirectory, { recursive: true });
}
app.use("/uploads", express.static(uploadsDirectory));

// =======================
// Upload Image
// =======================
app.post(
    "/api/upload",
    upload.single("image"),
    (req, res) => {
        if (!req.file) {
            return res.status(400).json({
                message: "No Image Selected"
            });
        }

        res.json({
            image: `/uploads/${req.file.filename}`
        });
    }
);

// =======================
// API Routes
// =======================
app.use("/api/products", productRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/admin", adminRoutes);

// =======================
// Test Route
// =======================
app.get("/", (req, res) => {
    res.json({
        message: "MS Computer Backend is Running ✅"
    });
});

// =======================
// Error Handler
// =======================
app.use((err, req, res, next) => {
    console.log(err);
    res.status(500).json({
        message: "Something went wrong"
    });
});

// =======================
// MongoDB Connection
// =======================
const startServer = async () => {
    try {
        if (!process.env.MONGODB_URI) {
            console.log("❌ MONGODB_URI is missing in .env");
            return;
        }

        await mongoose.connect(process.env.MONGODB_URI);

        console.log("✅ MongoDB Connected Successfully");

        // ✅ التعديل المهم لـ Railway: الاستماع على 0.0.0.0
        app.listen(PORT, "0.0.0.0", () => {
            console.log(`🚀 Server running on port ${PORT}`);
        });

    } catch (err) {
        console.log("❌ MongoDB Connection Error");
        console.log(err);
    }
};

startServer();