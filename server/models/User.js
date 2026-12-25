const mongoose = require("mongoose");
const { stateIds, ownershipValues } = require("../utils/farmingProfile");

const farmingProfileSchema = new mongoose.Schema({
    stateId: {type: String, enum: stateIds},
    totalLandholdingHectares: {type: Number, min: 0, validate: Number.isFinite},
    landOwnership: {type: String, enum: ownershipValues},
}, {_id: false});

const userSchema = new mongoose.Schema(
    {
        farmingProfile: {type: farmingProfileSchema, default: undefined},
        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        password: {
            type: String,
            required: true,
        },

        phone: {
            type: String,
            default: "",
            trim: true,
        },

        role: {
            type: String,
            enum: ["Farmer", "Admin"],
            default: "Farmer",
        },

        isVerified: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("User", userSchema);
