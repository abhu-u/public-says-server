import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Event name is required'],
      trim: true,
      maxlength: 160,
    },
    customTitle: {
      type: String,
      trim: true,
      default: '',
      maxlength: 200,
    },
    heroImage: {
      type: String,
      trim: true,
      default: '',
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    eventDate: {
      type: Date,
      required: [true, 'Event start date is required'],
      index: true,
    },
    endDate: {
      type: Date,
      default: null,
    },
    hasTime: {
      type: Boolean,
      default: true,
    },
    categoryIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Category',
        },
      ],
      default: [],
      index: true,
    },
    pollIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Poll',
        },
      ],
      default: [],
      index: true,
    },
    // Legacy single-poll field kept for backwards compatibility
    pollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Poll',
      default: null,
    },
    markerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EventMarker',
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Event', eventSchema);

