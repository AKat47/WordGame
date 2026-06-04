import mongoose from "mongoose";

const shareSchema = new mongoose.Schema({
  code:      { type: String, required: true, unique: true, index: true, uppercase: true },
  words:     { type: mongoose.Schema.Types.Mixed, required: true }, // array of word objects
  ownerName: { type: String, default: "" },          // optional display name
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, { timestamps: true });

export const Share = mongoose.model("Share", shareSchema);
