import mongoose from 'mongoose';

// Append-only, immutable vote event log — votes are never overwritten.
const voteEventSchema = new mongoose.Schema(
  {
    pollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Poll',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    optionId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    optionText: {
      type: String,
      required: true,
      trim: true,
    },
    reason: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300,
    },
    location: {
      type: String,
      trim: true,
      default: '',
    },
    isChange: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

voteEventSchema.index({ pollId: 1, userId: 1, createdAt: -1 });

export default mongoose.model('VoteEvent', voteEventSchema);

