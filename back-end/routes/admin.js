const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const AdminAccount = require("../models/AdminAccount");
const { authenticateAdmin } = require("../middleware/adminAuth");

const router = express.Router();
const loginAttempts = new Map();

function getAttemptKey(req) {
    return `${req.ip}:${req.body.username?.trim().toLowerCase() || "unknown"}`;
}

async function getOrCreateBootstrapAdmin() {
    let account = await AdminAccount.findOne();
    if (account) return account;

    const username = process.env.ADMIN_USERNAME;
    const password = process.env.ADMIN_PASSWORD;
    if (!username || !password) return null;

    account = new AdminAccount({
        username: username.trim(),
        passwordHash: await bcrypt.hash(password, 12)
    });
    await account.save();
    return account;
}

router.post("/login", async (req, res) => {
    const username = req.body.username?.trim();
    const password = req.body.password || "";
    if (!username || !password) {
        return res.status(400).json({ success: false, message: "Username and password are required" });
    }

    const key = getAttemptKey(req);
    const attempts = loginAttempts.get(key) || { count: 0, blockedUntil: 0 };
    if (attempts.blockedUntil > Date.now()) {
        return res.status(429).json({ success: false, message: "Too many attempts. Please try again later." });
    }

    try {
        const account = await getOrCreateBootstrapAdmin();
        if (!account || account.username !== username) {
            attempts.count += 1;
            if (attempts.count >= 5) attempts.blockedUntil = Date.now() + 15 * 60 * 1000;
            loginAttempts.set(key, attempts);
            return res.status(401).json({ success: false, message: "Invalid administrator credentials" });
        }

        const valid = await bcrypt.compare(password, account.passwordHash);
        if (!valid) {
            attempts.count += 1;
            if (attempts.count >= 5) attempts.blockedUntil = Date.now() + 15 * 60 * 1000;
            loginAttempts.set(key, attempts);
            return res.status(401).json({ success: false, message: "Invalid administrator credentials" });
        }

        loginAttempts.delete(key);
        const token = jwt.sign(
            { kind: "admin", adminId: account._id.toString(), role: "admin" },
            process.env.JWT_SECRET || "MSCOMPUTER_SECRET",
            { expiresIn: "8h" }
        );
        res.json({ success: true, token, admin: { username: account.username } });
    } catch (err) {
        console.error("ADMIN LOGIN ERROR:", err);
        res.status(500).json({ success: false, message: "Server Error" });
    }
});

router.get("/me", authenticateAdmin, (req, res) => {
    res.json({ success: true, admin: { username: req.admin.username } });
});

router.put("/credentials", authenticateAdmin, async (req, res) => {
    const currentUsername = req.body.currentUsername?.trim();
    const currentPassword = req.body.currentPassword || "";
    const newUsername = req.body.newUsername?.trim();
    const newPassword = req.body.newPassword || "";
    const confirmPassword = req.body.confirmPassword || "";

    if (!currentUsername || !currentPassword || !newUsername || !newPassword || !confirmPassword) {
        return res.status(400).json({ success: false, message: "All credential fields are required" });
    }
    if (newUsername.length < 3) {
        return res.status(400).json({ success: false, message: "New username must be at least 3 characters" });
    }
    if (newPassword.length < 8) {
        return res.status(400).json({ success: false, message: "New password must be at least 8 characters" });
    }
    if (newPassword !== confirmPassword) {
        return res.status(400).json({ success: false, message: "New passwords do not match" });
    }

    try {
        if (req.admin.username !== currentUsername) {
            return res.status(401).json({ success: false, message: "Current username or password is incorrect" });
        }
        const valid = await bcrypt.compare(currentPassword, req.admin.passwordHash);
        if (!valid) {
            return res.status(401).json({ success: false, message: "Current username or password is incorrect" });
        }

        const existing = await AdminAccount.findOne({
            username: newUsername,
            _id: { $ne: req.admin._id }
        });
        if (existing) {
            return res.status(409).json({ success: false, message: "That username is already in use" });
        }

        req.admin.username = newUsername;
        req.admin.passwordHash = await bcrypt.hash(newPassword, 12);
        await req.admin.save();

        res.json({ success: true, message: "Admin credentials updated. Please sign in again.", admin: { username: newUsername } });
    } catch (err) {
        console.error("ADMIN CREDENTIAL UPDATE ERROR:", err);
        res.status(500).json({ success: false, message: "Server Error" });
    }
});

module.exports = router;
