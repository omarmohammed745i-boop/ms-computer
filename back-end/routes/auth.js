const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const upload = require("../middleware/upload");
const { authenticate } = require("../middleware/auth");
const { authenticateAdmin } = require("../middleware/adminAuth");

const User = require("../models/user");

const router = express.Router();

// ============================
// Passport Google Strategy
// ============================
passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: "https://ms-computer-production-a3b81140.up.railway.app/api/auth/google/callback",
    proxy: true  // ✅ السطر المهم
},async (accessToken, refreshToken, profile, done) => {
    try {
        console.log("🔍 Google Profile:", profile.id, profile.emails?.[0]?.value);

        const email = profile.emails?.[0]?.value?.toLowerCase();
        const name = profile.displayName || "Google User";
        const image = profile.photos?.[0]?.value || "/photos/default-avatar.png";

        if (!email) {
            return done(new Error("No email from Google"), null);
        }

        let user = await User.findOne({ email });

        if (!user) {
            user = new User({
                name,
                email,
                password: await bcrypt.hash("google:" + profile.id + ":" + crypto.randomBytes(32).toString("hex"), 12),
                image,
                role: "user"
            });
            await user.save();
            console.log("✅ New user created via Google:", email);
        } else {
            if (!user.image || user.image === "/photos/default-avatar.png") {
                user.image = image;
                await user.save();
            }
            console.log("✅ Existing user logged in via Google:", email);
        }

        return done(null, user);

    } catch (err) {
        console.error("❌ Google Strategy Error:", err);
        return done(err, null);
    }
}));

passport.serializeUser((user, done) => {
    done(null, user._id);
});

passport.deserializeUser(async (id, done) => {
    try {
        const user = await User.findById(id);
        done(null, user);
    } catch (err) {
        done(err, null);
    }
});

// ============================
// Generate Token
// ============================
function generateToken(user) {
    return jwt.sign(
        {
            id: user._id,
            role: user.role
        },
        process.env.JWT_SECRET || "MSCOMPUTER_SECRET",
        {
            expiresIn: "7d"
        }
    );
}

router.get("/me", authenticate, (req, res) => {
    res.json({
        success: true,
        user: {
            id: req.user._id.toString(),
            name: req.user.name,
            email: req.user.email,
            phone: req.user.phone || "",
            image: req.user.image || "/photos/default-avatar.png",
            role: "user"
        }
    });
});

// ============================
// Register
// ============================
router.post("/register", async (req, res) => {
    try {
        const name = req.body.name?.trim();
        const email = req.body.email?.trim().toLowerCase();
        const password = req.body.password?.trim();
        const phone = req.body.phone?.trim() || "";

        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Please fill all fields"
            });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address"
            });
        }
        if (password.length < 6) {
            return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
        }

        const existingUser = await User.findOne({ email });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "Email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new User({
            name,
            email,
            password: hashedPassword,
            phone,
            role: "user"
        });
        await user.save();
        const token = generateToken(user);

        res.status(201).json({
            success: true,
            token,
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                image: user.image || "/photos/default-avatar.png",
                role: user.role
            }
        });

    } catch (err) {
        if (err && err.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Email already exists"
            });
        }
        console.error("Registration failed:", err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

// ============================
// Login
// ============================
router.post("/login", async (req, res) => {
    try {
        const email = req.body.email?.trim().toLowerCase();
        const password = req.body.password?.trim();

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Please enter email and password"
            });
        }

        const user = await User.findOne({ email });

        if (!user) {
            return res.status(400).json({
                success: false,
                message: "Invalid Email or Password"
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: "Invalid Email or Password"
            });
        }

        const token = generateToken(user);

        res.json({
            success: true,
            token,
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                image: user.image || "/photos/default-avatar.png",
                role: user.role
            }
        });

    } catch (err) {
        console.log(err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

// ============================
// Google OAuth - Start
// ============================
router.get("/google",
    passport.authenticate("google", {
        scope: ["profile", "email"]
    })
);

// ============================
// Google OAuth - Callback
// ============================
router.get("/google/callback",
    passport.authenticate("google", {
        failureRedirect: `${process.env.FRONTEND_URL || "https://ms-computer-g5rs4rz8n-omarmohammed745i-boop.vercel.app"}/login.html?error=google_failed`,
        session: false
    }),
    (req, res) => {
        try {
            const user = req.user;
            const token = generateToken(user);

            const userData = encodeURIComponent(JSON.stringify({
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                image: user.image || "/photos/default-avatar.png",
                role: user.role
            }));

            res.redirect(
                `${process.env.FRONTEND_URL || "https://ms-computer-g5rs4rz8n-omarmohammed745i-boop.vercel.app"}/google-callback.html?token=${token}&user=${userData}`
            );

        } catch (err) {
            console.log(err);
            res.redirect(`${process.env.FRONTEND_URL || "https://ms-computer-g5rs4rz8n-omarmohammed745i-boop.vercel.app"}/login.html?error=server_error`);
        }
    }
);
// ============================
// Upload Avatar
// ============================
router.post("/upload-avatar/:id", authenticate, upload.single("avatar"), async (req, res) => {
    try {
        if (req.user.role !== "admin" && req.user._id.toString() !== req.params.id) {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "No file uploaded"
            });
        }

        const imageUrl = `/uploads/${req.file.filename}`;

        const user = await User.findByIdAndUpdate(
            req.params.id,
            { image: imageUrl },
            { new: true }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.json({
            success: true,
            message: "Avatar uploaded successfully",
            image: imageUrl
        });

    } catch (err) {
        console.log(err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

// ============================
// Update Profile
// ============================
router.put("/update-profile/:id", authenticate, async (req, res) => {
    try {
        if (req.user.role !== "admin" && req.user._id.toString() !== req.params.id) {
            return res.status(403).json({ success: false, message: "Forbidden" });
        }
        const { name, image } = req.body;

        if (!name) {
            return res.status(400).json({
                success: false,
                message: "Name is required"
            });
        }

        const user = await User.findByIdAndUpdate(
            req.params.id,
            {
                name: name.trim(),
                image: image || "/photos/default-avatar.png"
            },
            { new: true }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.json({
            success: true,
            message: "Profile Updated Successfully",
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                image: user.image || "/photos/default-avatar.png",
                role: user.role
            }
        });

    } catch (err) {
        console.log(err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

// ============================
// GET ALL USERS (ADMIN)
// ============================
router.get("/users", authenticateAdmin, async (req, res) => {
    try {
        const users = await User.find().select("-password -isVerified -verificationCode -verificationCodeExpires");
        res.json(users);
    } catch (err) {
        console.log(err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

// ============================
// ✅ UPDATE USER ROLE (ADMIN)
// ============================
router.put("/users/:id", authenticateAdmin, (req, res) => {
    res.status(410).json({
        success: false,
        message: "Admin promotion through customer accounts is disabled"
    });
});

// ============================
// ✅ DELETE USER (ADMIN)
// ============================
router.delete("/users/:id", authenticateAdmin, async (req, res) => {
    try {
        const user = await User.findByIdAndDelete(req.params.id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.json({
            success: true,
            message: "User deleted successfully"
        });

    } catch (err) {
        console.log(err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
});

module.exports = router;