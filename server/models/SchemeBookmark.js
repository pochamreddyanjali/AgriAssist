const {
  Schema,
  model
} = require("mongoose");
const schema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    required: true,
    ref: "User"
  },
  schemeId: {
    type: Schema.Types.ObjectId,
    required: true,
    ref: "GovernmentScheme"
  }
}, {
  timestamps: true
});
schema.index({
  userId: 1,
  schemeId: 1
}, {
  unique: true
});
schema.index({
  userId: 1,
  createdAt: -1,
  _id: -1
});
module.exports = model("SchemeBookmark", schema);
