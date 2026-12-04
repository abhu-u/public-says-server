import mongoose from 'mongoose';

const commentSchema = new mongoose.Schema(
  {
    articleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Article',
      required: [true, 'Article is required'],
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    authorName: {
      type: String,
      required: [true, 'Commenter name is required'],
      trim: true,
      maxlength: 100,
    },
    isAnonymous: {
      type: Boolean,
      default: false,
    },
    votedOptionIdAtPost: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    votedOptionTextAtPost: {
      type: String,
      trim: true,
      default: 'Not voted',
    },
    content: {
      type: String,
      required: [true, 'Comment content is required'],
      trim: true,
      maxlength: 2000,
    },
    moderationStatus: {
      type: String,
      enum: ['active', 'auto_filtered', 'admin_removed', 'permanently_deleted'],
      default: 'active',
      index: true,
    },
    moderationType: {
      type: String,
      enum: ['none', 'automatic', 'manual'],
      default: 'none',
    },
    matchedWords: {
      type: [String],
      default: [],
    },
    moderatedAt: {
      type: Date,
      default: null,
    },
    moderatedBy: {
      type: String,
      trim: true,
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Comment', commentSchema);

