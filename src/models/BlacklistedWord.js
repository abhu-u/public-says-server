import mongoose from 'mongoose';

const blacklistedWordSchema = new mongoose.Schema(
  {
    word: {
      type: String,
      required: [true, 'Word is required'],
      trim: true,
      lowercase: true,
      maxlength: 100,
    },
    language: {
      type: String,
      enum: ['en', 'hi', 'other'],
      default: 'en',
      index: true,
    },
  },
  { timestamps: true }
);

blacklistedWordSchema.index({ word: 1, language: 1 }, { unique: true });

export default mongoose.model('BlacklistedWord', blacklistedWordSchema);

