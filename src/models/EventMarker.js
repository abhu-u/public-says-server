import mongoose from 'mongoose';

const eventMarkerSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Marker title is required'],
      trim: true,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    markerDate: {
      type: Date,
      required: [true, 'Marker date & time is required'],
      index: true,
    },
    color: {
      type: String,
      enum: ['red', 'blue', 'green'],
      default: 'red',
    },
    // Multi-assignment fields (polls, categories, events)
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
    eventIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Event',
        },
      ],
      default: [],
      index: true,
    },
    // Legacy single-target fields kept synced for backwards compatibility
    targetType: {
      type: String,
      enum: ['poll', 'category', 'event', 'multi'],
      default: 'multi',
      index: true,
    },
    pollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Poll',
      default: null,
      index: true,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
      index: true,
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('EventMarker', eventMarkerSchema);
