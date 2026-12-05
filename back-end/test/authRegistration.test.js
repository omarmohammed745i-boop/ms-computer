const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const crypto = require("node:crypto");
const http = require("node:http");
const Module = require("node:module");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const express = require("express");

const userPath = require.resolve("../models/user");
const passportPath = require.resolve("passport");
const googleStrategyPath = require.resolve("passport-google-oauth20");
const routePath = require.resolve("../routes/auth");

const users = new Map();

class FakeUser {
    constructor(data) {
        Object.assign(this, {
            _id: crypto.randomBytes(12).toString("hex"),
            image: "/photos/default-avatar.png",
            role: "user",
            isVerified: true,
            verificationCode: null,
            verificationCodeExpires: null
        }, data);
    }

    async save() {
        const existingUser = users.get(this.email);
        if (existingUser && existingUser._id !== this._id) {
            const error = new Error("Duplicate email");
            error.code = 11000;
            throw error;
        }
        users.set(this.email, this);
        return this;
    }

    static async findOne({ email }) {
        return users.get(email) || null;
    }

    static findById(id) {
        return {
            select: async () => Array.from(users.values()).find(user => user._id === id) || null
        };
    }
}

function installMockModule(modulePath, exports) {
    const mock = new Module(modulePath);
    mock.filename = modulePath;
    mock.loaded = true;
    mock.exports = exports;
    require.cache[modulePath] = mock;
}

installMockModule(userPath, FakeUser);
installMockModule(passportPath, {
    use() {},
    serializeUser() {},
    deserializeUser() {},
    authenticate() {
        return (req, res, next) => next();
    }
});
installMockModule(googleStrategyPath, {
    Strategy: class GoogleStrategy {
        constructor() {}
    }
});
delete require.cache[routePath];

const router = require("../routes/auth");
const app = express();
app.use(express.json(), router);

let server;
let baseUrl;

before(async () => {
    process.env.JWT_SECRET = "auth-registration-test-secret";
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
    });
});

async function post(pathname, body) {
    const response = await fetch(`${baseUrl}${pathname}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    const data = response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : {};
    return { response, data };
}

test("registration creates a hashed-password account and returns an authenticated session", async () => {
    users.clear();
    const { response, data } = await post("/register", {
        name: "New Customer",
        email: "new@example.com",
        phone: "123456",
        password: "secure-password"
    });

    assert.equal(response.status, 201);
    assert.equal(data.success, true);
    assert.equal(data.user.email, "new@example.com");
    assert.ok(data.token);

    const user = users.get("new@example.com");
    assert.notEqual(user.password, "secure-password");
    assert.equal(await bcrypt.compare("secure-password", user.password), true);
    assert.equal(user.isVerified, true);
    assert.equal(user.verificationCode, null);
    assert.equal(user.verificationCodeExpires, null);
    assert.equal(jwt.verify(data.token, process.env.JWT_SECRET).id, user._id);

    const sessionResponse = await fetch(`${baseUrl}/me`, {
        headers: { Authorization: `Bearer ${data.token}` }
    });
    const sessionData = await sessionResponse.json();
    assert.equal(sessionResponse.status, 200);
    assert.equal(sessionData.user.id, user._id);
});

test("duplicate registration does not replace an existing customer account", async () => {
    users.clear();
    const existing = new FakeUser({
        name: "Existing Customer",
        email: "existing@example.com",
        password: await bcrypt.hash("existing-password", 10),
        isVerified: false,
        verificationCode: "legacy-code"
    });
    await existing.save();

    const { response } = await post("/register", {
        name: "Replacement",
        email: "existing@example.com",
        password: "replacement-password"
    });

    assert.equal(response.status, 409);
    assert.equal(users.get("existing@example.com")._id, existing._id);
    assert.equal(await bcrypt.compare("existing-password", existing.password), true);
});

test("legacy unverified and verified accounts can log in with the correct password", async () => {
    users.clear();
    const legacyUser = new FakeUser({
        name: "Legacy Customer",
        email: "legacy@example.com",
        password: await bcrypt.hash("legacy-password", 10),
        isVerified: false,
        verificationCode: "expired-legacy-code",
        verificationCodeExpires: new Date(0)
    });
    const verifiedUser = new FakeUser({
        name: "Verified Customer",
        email: "verified@example.com",
        password: await bcrypt.hash("verified-password", 10),
        isVerified: true
    });
    await legacyUser.save();
    await verifiedUser.save();

    const legacyLogin = await post("/login", {
        email: "legacy@example.com",
        password: "legacy-password"
    });
    const verifiedLogin = await post("/login", {
        email: "verified@example.com",
        password: "verified-password"
    });

    assert.equal(legacyLogin.response.status, 200);
    assert.ok(legacyLogin.data.token);
    assert.equal(verifiedLogin.response.status, 200);
    assert.ok(verifiedLogin.data.token);
});

test("invalid passwords are rejected and verification endpoints no longer exist", async () => {
    users.clear();
    await new FakeUser({
        name: "Customer",
        email: "customer@example.com",
        password: await bcrypt.hash("correct-password", 10),
        isVerified: false
    }).save();

    const invalidLogin = await post("/login", {
        email: "customer@example.com",
        password: "wrong-password"
    });
    const verificationRequest = await post("/verify-email", {
        email: "customer@example.com",
        code: "123456"
    });

    assert.equal(invalidLogin.response.status, 400);
    assert.equal(invalidLogin.data.success, false);
    assert.equal(verificationRequest.response.status, 404);
});
