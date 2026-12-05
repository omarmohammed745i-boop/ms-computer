const jwt = require("jsonwebtoken");
const AdminAccount = require("../models/AdminAccount");

async function authenticateAdmin(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ") ? header.slice(7) : null;
        if (!token) {
            return res.status(401).json({ success: false, message: "Admin authentication required" });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET || "MSCOMPUTER_SECRET");
        if (decoded.kind !== "admin" || !decoded.adminId) {
            return res.status(403).json({ success: false, message: "Administrator access required" });
        }

        const account = await AdminAccount.findById(decoded.adminId);
        if (!account) {
            return res.status(401).json({ success: false, message: "Administrator account not found" });
        }

        req.admin = account;
        next();
    } catch (err) {
        return res.status(401).json({ success: false, message: "Invalid or expired admin session" });
    }
}

module.exports = { authenticateAdmin };
