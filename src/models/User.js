import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      default: 'Public Says Reader',
      maxlength: 100,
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
    role: {
      type: String,
      enum: ['user', 'moderator', 'editor', 'admin', 'super_admin'],
      default: 'user',
      index: true,
    },
    isSuperAdmin: {
      type: Boolean,
      default: false,
      index: true,
    },
    permissions: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isVerified: {
      type: Boolean,
      default: true,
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

export default mongoose.model('User', userSchema);

