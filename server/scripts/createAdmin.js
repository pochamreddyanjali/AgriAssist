const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");

async function createAdmin() {
    const { ADMIN_NAME, ADMIN_EMAIL, MONGO_URI } = process.env;
    const email = ADMIN_EMAIL?.trim().toLowerCase();
    if (process.argv.length !== 3 || process.argv[2] !== "--create" ||
        !MONGO_URI || !ADMIN_NAME?.trim() || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        process.stdin.isTTY) throw Error();

    let input = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
        input += chunk;
        if (Buffer.byteLength(input) > 74) throw Error();
    }
    const password = input.replace(/\r?\n$/, "");
    if ([...password.trim()].length < 15 || Buffer.byteLength(password) > 72 || /[\r\n\0]/.test(password)) throw Error();
    const account = new User({ name: ADMIN_NAME, email, password: await bcrypt.hash(password, 10),
        role: "Admin", isVerified: true });
    await account.validate();
    try {
        await mongoose.connect(MONGO_URI, { autoIndex: false, autoCreate: false });
        await User.collection.createIndex({ email: 1 }, { unique: true });
        if (await User.exists({ email }).collation({locale:"en", strength:2})) throw Error();
        await account.save();
        console.log("Administrator created.");
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) createAdmin().catch(() => {
    console.error("Provisioning failed. Check arguments, configuration, password requirements, email conflicts and index permissions.");
    process.exitCode = 1;
});
