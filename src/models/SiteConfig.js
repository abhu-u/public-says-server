import mongoose from 'mongoose';

const categoryHighlightSchema = new mongoose.Schema(
  {
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    articleIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Article' }],
      default: [],
    },
  },
  { _id: false }
);

const siteConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'homepage',
    },
    heroCount: {
      type: Number,
      default: 5,
      min: 1,
      max: 5,
    },
    heroArticleIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Article' }],
      default: [],
    },
    rhsArticleIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Article' }],
      default: [],
    },
    categoryHighlights: {
      type: [categoryHighlightSchema],
      default: [],
    },
    categoryPopular: {
      type: [categoryHighlightSchema],
      default: [],
    },
    highlightedEventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.model('SiteConfig', siteConfigSchema);

