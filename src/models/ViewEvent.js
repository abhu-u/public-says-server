import mongoose from 'mongoose';

const viewEventSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ['article', 'poll', 'event'],
      required: true,
      index: true,
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    location: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    ageGroup: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    gender: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
  },
  { timestamps: true }
);

viewEventSchema.index({ entityType: 1, createdAt: -1 });
viewEventSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
viewEventSchema.index({ categoryId: 1, createdAt: -1 });

export default mongoose.model('ViewEvent', viewEventSchema);
