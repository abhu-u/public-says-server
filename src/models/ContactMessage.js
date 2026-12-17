import mongoose from 'mongoose';

export const CONTACT_CATEGORIES = [
  'General Inquiry',
  'Editorial & News Tip',
  'Partnerships & Media',
  'Technical Support',
  'Feedback & Polls',
];

export const CONTACT_STATUSES = ['New', 'In Review', 'Resolved', 'Archived'];

const contactMessageSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 180,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
      maxlength: 40,
    },
    category: {
      type: String,
      enum: CONTACT_CATEGORIES,
      default: 'General Inquiry',
    },
    subject: {
      type: String,
      default: '',
      trim: true,
      maxlength: 180,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    status: {
      type: String,
      enum: CONTACT_STATUSES,
      default: 'New',
      index: true,
    },
    adminNotes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedBy: {
      type: String,
      default: '',
      trim: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

contactMessageSchema.index({ createdAt: -1 });
contactMessageSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('ContactMessage', contactMessageSchema);
