const mongoose = require("mongoose");

const adminAccountSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        minlength: 3
    },
    passwordHash: {
        type: String,
        required: true
    }
}, {
    timestamps: true
});

module.exports = mongoose.model("AdminAccount", adminAccountSchema);
