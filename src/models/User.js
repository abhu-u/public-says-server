import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      default: 'Public Says Reader',
      maxlength: 100,
    },
    username: {
      type: String,
      trim: true,
      default: '',
      maxlength: 50,
    },
    phone: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      sparse: true,
      unique: true,
    },
    authProvider: {
      type: String,
      enum: ['phone_otp', 'google', 'facebook', 'x', 'linkedin', 'email'],
      default: 'phone_otp',
    },
    googleId: {
      type: String,
      trim: true,
      sparse: true,
      index: true,
    },
    avatarUrl: {
      type: String,
      trim: true,
      default: '',
    },
    passwordHash: {
      type: String,
      default: '',
    },
    resetToken: {
      type: String,
      default: '',
    },
    resetTokenExpires: {
      type: Date,
      default: null,
    },
    isVerified: {
      type: Boolean,
      default: true,
    },
    age: {
      type: Number,
      default: null,
      min: 13,
      max: 120,
    },
    ageGroup: {
      type: String,
      trim: true,
      default: '',
    },
    gender: {
      type: String,
      trim: true,
      default: '',
    },
    location: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    country: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    city: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    // Captured from IP at signup for admin analytics. Hidden from consumer responses.
    city: {
      type: String,
      trim: true,
      default: '',
      select: false,
      index: true,
    },
    consentGiven: {
      type: Boolean,
      default: false,
    },
    followedCategories: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
      default: [],
    },
    followedTags: {
      type: [String],
      default: [],
    },
    notificationPrefs: {
      push: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      frequency: {
        type: String,
        enum: ['instant', 'daily', 'weekly'],
        default: 'daily',
      },
      newPolls: { type: Boolean, default: true },
      trending: { type: Boolean, default: true },
      recheckin: { type: Boolean, default: true },
    },
    streakCount: {
      type: Number,
      default: 0,
    },
    lastVotedAt: {
      type: Date,
      default: null,
    },
    badges: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

function hideAnalyticsCity(_doc, ret) {
  delete ret.city;
  return ret;
}

userSchema.set('toJSON', { transform: hideAnalyticsCity });
userSchema.set('toObject', { transform: hideAnalyticsCity });

export default mongoose.model('User', userSchema);

