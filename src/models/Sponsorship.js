import mongoose from 'mongoose';

const sponsorshipSchema = new mongoose.Schema(
  {
    sponsorName: {
      type: String,
      required: [true, 'Sponsor name is required'],
      trim: true,
      maxlength: 140,
    },
    tagline: {
      type: String,
      trim: true,
      default: '',
      maxlength: 220,
    },
    logoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    websiteUrl: {
      type: String,
      trim: true,
      default: '',
    },
    placement: {
      type: String,
      enum: ['Homepage', 'Category Page', 'Events Page', 'Poll Card', 'Homepage Banner', 'Event Page'],
      default: 'Homepage',
      index: true,
    },
    contentType: {
      type: String,
      enum: ['Sponsored Event', 'Highlighted Event', 'Sponsored Content'],
      default: 'Sponsored Content',
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      default: null,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    pollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Poll',
      default: null,
    },
    budget: {
      type: Number,
      default: 0,
      min: 0,
    },
    impressions: {
      type: Number,
      default: 0,
      min: 0,
    },
    clicks: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['Active', 'Paused', 'Ended'],
      default: 'Active',
      index: true,
    },
    startDate: {
      type: Date,
      default: null,
    },
    endDate: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Sponsorship', sponsorshipSchema);

