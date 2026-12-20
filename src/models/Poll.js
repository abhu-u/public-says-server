import mongoose from 'mongoose';

const pollOptionSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: [true, 'Option text is required'],
      trim: true,
      maxlength: 200,
    },
  },
  { _id: true }
);

const pollSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: [true, 'Poll question is required'],
      trim: true,
      maxlength: 300,
    },
    options: {
      type: [pollOptionSchema],
      validate: {
        validator: function (arr) {
          if (this.status === 'Draft') return Array.isArray(arr);
          return Array.isArray(arr) && arr.length >= 2;
        },
        message: 'A poll must have at least 2 options',
      },
    },
    status: {
      type: String,
      enum: ['Active', 'Closed', 'Draft'],
      default: 'Active',
      index: true,
    },
    votingSettings: {
      showResultsImmediately: { type: Boolean, default: true },
      resultsVisibility: {
        type: String,
        enum: ['immediate', 'after_close', 'scheduled', 'never'],
        default: 'immediate',
      },
      resultsVisibleAt: { type: Date, default: null },
      allowEditVote: { type: Boolean, default: false },
      closesAt: { type: Date, default: null },
      chartsDisabled: { type: Boolean, default: true },
      // null / 0 → show charts immediately; N → hide until N votes reached
      minVotesToShowCharts: { type: Number, default: null, min: 0 },
      showInsightsToViewers: { type: Boolean, default: false },
    },
    correctAnswerConfig: {
      correctOptionId: { type: mongoose.Schema.Types.ObjectId, default: null },
      revealMode: {
        type: String,
        enum: ['none', 'immediate', 'scheduled'],
        default: 'none',
      },
      revealAt: { type: Date, default: null },
    },
    // Optional link to Events (multi-event support; eventId kept synced as primary for compatibility)
    eventIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Event',
      },
    ],
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      default: null,
      index: true,
    },
    views: {
      type: Number,
      default: 0,
      index: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Poll', pollSchema);

