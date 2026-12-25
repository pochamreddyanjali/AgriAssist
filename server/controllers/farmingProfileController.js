const User = require("../models/User");
const { profileUpdate, ProfileInputError } = require("../utils/farmingProfile");

const projection = "farmingProfile -_id";

async function respond(req, res, updateRequested) {
    const id = String(req.user?._id ?? "");
    const deny = () => res.status(401).json({success: false, message: "Invalid or expired authentication"});
    if (!/^[a-f0-9]{24}$/i.test(id)) return deny();
    const filter = {_id: id, deletedAt: null, isVerified: {$ne: false}};
    try {
        const update = updateRequested ? profileUpdate(req.body) : {};
        const lookup = Object.keys(update).length
            ? User.findOneAndUpdate(filter, update, {new: true, runValidators: true, strictQuery: false})
            : User.findOne(filter).setOptions({strictQuery: false});
        const account = await lookup.select(projection).lean();
        if (!account) return deny();

        const profile = {};
        for (const key of ["stateId", "totalLandholdingHectares", "landOwnership"]) {
            const value = account.farmingProfile?.[key];
            if (value != null) profile[key] = value;
        }
        return res.json({success: true, farmingProfile: profile});
    } catch (error) {
        if (error instanceof ProfileInputError || error.name === "ValidationError") {
            return res.status(400).json({success: false, message: error instanceof ProfileInputError
                ? error.message : "Invalid farming profile."});
        }
        return res.status(503).json({success: false, message: "Farming profile temporarily unavailable."});
    }
}

module.exports = {
    getFarmingProfile: (req, res) => respond(req, res, false),
    updateFarmingProfile: (req, res) => respond(req, res, true),
};
